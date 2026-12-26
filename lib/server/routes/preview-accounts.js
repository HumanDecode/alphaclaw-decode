// Provider account bundles (Kevin Telegram 758, 763, 811/813).
// A named account (name, company, provider) holds a fixed set of credential slots:
//   OpenAI:    api_key + codex_oauth
//   Anthropic: api_key + setup_token
//   Gemini:    api_key
// Slots are set, replaced and cleared independently. Secrets never leave the server:
// responses expose only "set" booleans and timestamps. Codex OAuth tokens are written
// only into the named account's slot; this module never touches authProfiles, the
// gateway's own Codex profile, openclaw.json or onAuthChanged.
// Telegram 763: agents never pick a credential. Within an account the order is fixed:
// subscription credential first (Codex OAuth / setup token), then API key. Gemini is
// API key only. This preview stores and displays that order; it does not switch at
// runtime and makes no provider calls for it. The switching trigger is undecided.
// Telegram 771: every model is available to every agent, so agents no longer pick a
// primary/secondary model. An assignment is one optional saved account per provider
// (OpenAI, Anthropic, Gemini), filtered to the agent's company. UI and data only.
// Telegram 780/783: agents also pick a primary and a secondary model (different provider)
// from the Available Models list; without a selection the agent keeps its configured model.
// Telegram 774: selections are materialized into OpenClaw (see ../preview-runtime.js) with
// the interim stop-and-ask rule. Telegram 786/787: shared features pick one account's key.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  CODEX_OAUTH_REDIRECT_URI,
  CODEX_OAUTH_AUTHORIZE_URL,
  CODEX_OAUTH_CLIENT_ID,
  CODEX_OAUTH_SCOPE,
  CODEX_OAUTH_TOKEN_URL,
  kCodexOauthStateTtlMs,
} = require("../constants");
const { createPkcePair, parseCodexAuthorizationInput, getCodexAccountId } = require("../helpers");
const { createRuntime, familyOf, kFeatures, kApprovalMs } = require("../preview-runtime");
const { assertInstanceOwner } = require("../provider-accounts-instance");

const kUrl = "/api/models/preview-accounts";
const kSchema = 6;

const kSlots = {
  api_key: { label: "API key", billing: "Metered", entry: "secret" },
  codex_oauth: { label: "Codex OAuth", billing: "Subscription", entry: "oauth" },
  setup_token: { label: "Setup token", billing: "Subscription", entry: "secret" },
};
const kProviders = {
  OpenAI: { slots: ["codex_oauth", "api_key"] },
  Anthropic: { slots: ["setup_token", "api_key"] },
  Gemini: { slots: ["api_key"] },
};
// Telegram 800: companies as already defined for the fleet (Human Decode, Full Beaker and
// the Clover and Honeycomb clients). Agent -> company is chosen on the agent page and
// persisted server-side in a non-secret file on /data. main is fixed to Human Decode.
const kCompanyNames = ["Human Decode", "Full Beaker", "Clover", "Honeycomb"];
const kDefaultCompanies = { main: "Human Decode", luxo: "Full Beaker" };
const kLocked = { main: "Human Decode" };
const kAgentId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const createCompanies = ({ file, guard }) => {
  if (typeof guard !== "function") throw Error("companies: instance guard required");
  const read = () => {
    let j;
    try {
      j = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return { ...kDefaultCompanies };
      throw e;
    }
    if (!j || j.schema !== 1 || !j.agents || typeof j.agents !== "object" || Array.isArray(j.agents)) throw Error("company map schema mismatch");
    return j.agents;
  };
  const get = (agent) => {
    if (Object.hasOwn(kLocked, agent)) return kLocked[agent];
    const c = read()[agent];
    return kCompanyNames.includes(c) ? c : null;
  };
  const set = (agent, company) => {
    guard();
    const cur = read();
    if (company) cur[agent] = company; else delete cur[agent];
    Object.assign(cur, kLocked);
    const tmp = file + "." + crypto.randomUUID();
    try {
      fs.writeFileSync(tmp, JSON.stringify({ schema: 1, agents: cur }), { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  };
  return { read, get, set, file };
};
// Fixed credential order per provider (kProviders[p].slots): subscription first, then API key.
const orderLabel = (slot) => (kSlots[slot].billing === "Subscription" ? "Subscription" : "API key");
const kProviderNames = Object.keys(kProviders);
const emptyAssignment = () => Object.fromEntries(kProviderNames.map((p) => [p, null]));

// The account store lives on the persistent data volume like other AlphaClaw state
// (Telegram 811/813): <dataDir>/.provider-accounts/accounts, dir 0700, file 0600, outside
// the Git-tracked OpenClaw directory. It is created once (wx) and never rewritten on load or
// restart; an unrecognised schema stops the route (503) instead of being overwritten.
// Teardown is explicit: remove accounts (one or all) in the UI, or delete the store.
const createStore = ({ dir, guard, onFresh = () => {} }) => {
  if (typeof guard !== "function") throw Error("store: instance guard required");
  const file = path.join(dir, "accounts");
  const ensureDir = () => {
    fs.mkdirSync(dir, { mode: 0o700, recursive: true });
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) throw Error("unsafe store dir");
  };
  const writeAtomic = (state) => {
    guard();
    const tmp = path.join(dir, "." + crypto.randomUUID());
    try {
      fs.writeFileSync(tmp, JSON.stringify(state), { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  };
  const empty = () => ({ schema: kSchema, accounts: [], assignments: {}, models: {}, apiApprovals: {}, sharedDefaults: {} });
  const load = () => {
    ensureDir();
    let state;
    try {
      state = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      guard();
      const fresh = empty();
      fs.writeFileSync(file, JSON.stringify(fresh), { flag: "wx", mode: 0o600 });
      onFresh(fresh);
      return fresh;
    }
    if (!state || state.schema !== kSchema || !Array.isArray(state.accounts) || !state.assignments || typeof state.assignments !== "object" || !state.models || !state.apiApprovals || !state.sharedDefaults) {
      throw Error("store schema mismatch");
    }
    return state;
  };
  return { load, save: writeAtomic, file, dir, empty };
};

const slotView = (slot) => (slot ? { set: true, setAt: slot.setAt, ...(slot.expires ? { expires: slot.expires } : {}) } : { set: false });
const view = (s, build, rt, ctx) => ({
  accounts: s.accounts.map(({ id, name, company, provider, slots }) => ({
    id,
    name,
    company,
    provider,
    slots: Object.fromEntries(kProviders[provider].slots.map((k) => [k, slotView(slots[k])])),
    // Read-only, fixed order. Exposes only labels and set booleans, never secrets.
    order: kProviders[provider].slots.map((k) => ({ slot: k, label: orderLabel(k), set: !!slots[k] })),
  })),
  // Per agent, per provider: the chosen account id (or null for None) and whether that
  // account has any credential set. No model, no credential choice, no secrets.
  assignments: Object.fromEntries(
    Object.entries(s.assignments).map(([agent, row]) => [
      agent,
      Object.fromEntries(
        kProviderNames.map((p) => {
          const acct = row[p] ? s.accounts.find((a) => a.id === row[p]) : null;
          return [p, acct ? { account: acct.id, ready: kProviders[p].slots.some((k) => acct.slots[k]) } : null];
        }),
      ),
    ]),
  ),
  // Model selection per agent (null = keep configured model) and active one-time API
  // approvals with their expiry. Shared features: chosen account id per feature.
  models: Object.fromEntries(Object.entries(s.models).map(([a, m]) => [a, { primary: m.primary || null, secondary: m.secondary || null }])),
  apiApprovals: Object.fromEntries(Object.entries(s.apiApprovals).map(([a, row]) => [a, Object.fromEntries(Object.entries(row).filter(([, at]) => Date.now() - at < kApprovalMs).map(([p, at]) => [p, { expiresAt: at + kApprovalMs }]))])),
  sharedDefaults: Object.fromEntries(kProviderNames.map((p) => [p, s.sharedDefaults[p] || null])),
  // companies: agent -> company name, or null when the agent is not mapped (blocked).
  catalog: { providers: kProviders, slots: kSlots, companies: ctx.agentCompanies(), companyNames: kCompanyNames, lockedCompany: Object.keys(kLocked), features: kFeatures },
  availableModels: rt ? rt.availableModels() : [],
  // Model availability comes from Provider accounts only (Telegram 800). Gateway logins are
  // listed for information; they never make a model selectable.
  logins: { gateway: rt ? rt.gatewayLogins() : [], company: companyLogins(s) },
  runtime: rt ? { ...rt.summary(), lastSync: rt.lastSync } : null,
  build,
});
// Provider families with at least one saved account holding a credential, per company.
const companyLogins = (s) => Object.fromEntries(kCompanyNames.map((c) => [c, [...new Set(s.accounts.filter((a) => a.company === c && Object.keys(a.slots).length).map((a) => a.provider))]]));

const validName = (v) => typeof v === "string" && v.trim() && v.length <= 80;
const validSecret = (v) => typeof v === "string" && v.trim() && v.length <= 32768;

const registerPreviewAccounts = (app, opts = {}) => {
  const env = opts.env || process.env;
  // Failed or undeclared migration: legacy credentials stay in charge; nothing is synced.
  if (opts.featureOn === false || (opts.featureOn === undefined && !require("../preview-runtime").accountsFeatureOn())) {
    app.all(kUrl, (req, res) => res.status(503).json({ error: "Provider accounts are off on this instance (migration not applied). Existing logins and env keys are in use.", legacy: true }));
    return null;
  }
  // Incident 2026-12-25 (Telegram 834): explicit paths only, and every write is guarded.
  const dataDir = opts.dataDir;
  const openclawDir = opts.openclawDir;
  if (!dataDir || !openclawDir) throw Error("provider accounts: explicit dataDir and openclawDir are required");
  const guard = () => assertInstanceOwner({ dataDir, openclawDir });
  const companies = opts.companies || createCompanies({ file: path.join(dataDir, ".hd-preview-companies-v1.json"), guard });
  const rt = opts.runtime === false ? null : opts.runtime || createRuntime({ openclawDir, dataDir, agents: opts.agents, companyOf: (a) => companies.get(a) });
  const roster = () => (rt && rt.listAgents ? rt.listAgents() : opts.agents || Object.keys(kDefaultCompanies));
  const ctx = { agentCompanies: () => Object.fromEntries(roster().map((a) => [a, companies.get(a)])) };
  const runSync = (st) => {
    if (!rt) return;
    try {
      rt.lastSync = { ok: true, ...rt.sync(st) };
    } catch (e) {
      rt.lastSync = { ok: false, at: Date.now(), error: String(e && e.message || e).slice(0, 200) };
      throw e;
    }
  };
  // The store is the source of truth: managed profiles and selections not in it are removed
  // from the runtime when it is first created, and the runtime is re-derived from it at startup.
  const store = createStore({ dir: opts.storeDir || path.join(dataDir, ".provider-accounts"), guard, onFresh: (st) => { try { runSync(st); } catch {} } });
  if (rt && !opts.noStartupSync) {
    try { runSync(store.load()); } catch (e) { console.warn("[provider-accounts] startup sync failed: " + String(e && e.message || e).slice(0, 200)); }
  }
  // One-time API approvals expire after 24h; re-sync so the API key leaves the order.
  const expire = () => {
    try {
      const st = store.load();
      let changed = false;
      for (const row of Object.values(st.apiApprovals)) for (const [p, at] of Object.entries(row)) if (Date.now() - at >= kApprovalMs) { delete row[p]; changed = true; }
      if (changed) { store.save(st); runSync(st); }
    } catch {}
  };
  if (!opts.noTimer) setInterval(expire, 60 * 1000).unref();
  // Same-origin writes only: the Origin header must match this request's own host (or an
  // explicit origin in tests). No instance is named in code.
  const sameOrigin = (req) => {
    const o = req.get("origin");
    if (!o) return false;
    if (opts.origin) return o === opts.origin;
    try { return new URL(o).host === req.get("host"); } catch { return false; }
  };
  const fetchImpl = opts.fetch || ((...a) => fetch(...a));
  const build = (env.RAILWAY_GIT_COMMIT_SHA || "local").slice(0, 7) + " · decode-0.10.2";
  const oauthStates = new Map(); // state -> { verifier, accountId, createdAt }
  const sweep = () => {
    const now = Date.now();
    for (const [k, v] of oauthStates) if (now - v.createdAt > kCodexOauthStateTtlMs) oauthStates.delete(k);
  };

  app.all(kUrl, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const s = store.load();
      if (req.method === "GET") return res.json(view(s, build, rt, ctx));
      if (req.method !== "POST" || !sameOrigin(req) || !req.is("application/json")) return res.sendStatus(403);
      const b = req.body || {};
      const acct = typeof b.id === "string" ? s.accounts.find((a) => a.id === b.id) : null;
      const extra = {};
      switch (b.action) {
        case "create": {
          if (!kCompanyNames.includes(b.company) || !Object.hasOwn(kProviders, b.provider) || !validName(b.name)) return res.sendStatus(400);
          const id = crypto.randomUUID();
          s.accounts.push({ id, name: b.name.trim(), company: b.company, provider: b.provider, slots: {} });
          extra.created = id;
          break;
        }
        case "remove": {
          if (!acct) return res.sendStatus(404);
          s.accounts = s.accounts.filter((a) => a !== acct);
          // Removing an account sets that provider back to None for any agent using it.
          for (const [agent, row] of Object.entries(s.assignments)) {
            if (row[acct.provider] === acct.id) {
              row[acct.provider] = null;
              if (s.apiApprovals[agent]) delete s.apiApprovals[agent][acct.provider];
            }
          }
          if (s.sharedDefaults[acct.provider] === acct.id) delete s.sharedDefaults[acct.provider];
          break;
        }
        case "clearAll": {
          // Explicit teardown: every account, selection, approval and shared default.
          // Company mappings are kept; agents without a usable account stay blocked.
          if (Object.keys(b).some((k) => k !== "action") ) return res.sendStatus(400);
          Object.assign(s, store.empty());
          break;
        }
        case "setSlot": {
          if (!acct) return res.sendStatus(404);
          if (!kProviders[acct.provider].slots.includes(b.slot) || kSlots[b.slot].entry !== "secret" || !validSecret(b.secret)) return res.sendStatus(400);
          acct.slots[b.slot] = { secret: b.secret, setAt: Date.now() };
          break;
        }
        case "clearSlot": {
          if (!acct) return res.sendStatus(404);
          if (!kProviders[acct.provider].slots.includes(b.slot)) return res.sendStatus(400);
          delete acct.slots[b.slot];
          if (b.slot === "api_key" && s.sharedDefaults[acct.provider] === acct.id) delete s.sharedDefaults[acct.provider];
          break;
        }
        case "oauthStart": {
          if (!acct) return res.sendStatus(404);
          if (acct.provider !== "OpenAI") return res.sendStatus(400);
          sweep();
          const { verifier, challenge } = createPkcePair();
          const state = crypto.randomBytes(16).toString("hex");
          oauthStates.set(state, { verifier, accountId: acct.id, createdAt: Date.now() });
          const u = new URL(CODEX_OAUTH_AUTHORIZE_URL);
          u.searchParams.set("response_type", "code");
          u.searchParams.set("client_id", CODEX_OAUTH_CLIENT_ID);
          u.searchParams.set("redirect_uri", CODEX_OAUTH_REDIRECT_URI);
          u.searchParams.set("scope", CODEX_OAUTH_SCOPE);
          u.searchParams.set("code_challenge", challenge);
          u.searchParams.set("code_challenge_method", "S256");
          u.searchParams.set("state", state);
          u.searchParams.set("id_token_add_organizations", "true");
          u.searchParams.set("codex_cli_simplified_flow", "true");
          u.searchParams.set("originator", "pi");
          return res.json({ authUrl: u.toString(), redirectUri: CODEX_OAUTH_REDIRECT_URI, expiresInMs: kCodexOauthStateTtlMs });
        }
        case "oauthExchange": {
          if (!acct) return res.sendStatus(404);
          sweep();
          const { code, state } = parseCodexAuthorizationInput(b.input);
          const pending = state ? oauthStates.get(String(state)) : null;
          if (!code || !pending || pending.accountId !== acct.id) {
            return res.status(400).json({ error: "Sign-in expired or belongs to another account. Start again." });
          }
          oauthStates.delete(String(state));
          const tokenRes = await fetchImpl(CODEX_OAUTH_TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              client_id: CODEX_OAUTH_CLIENT_ID,
              code: String(code),
              code_verifier: pending.verifier,
              redirect_uri: CODEX_OAUTH_REDIRECT_URI,
            }),
          });
          const json = await tokenRes.json().catch(() => ({}));
          if (!tokenRes.ok || !json.access_token || !json.refresh_token || typeof json.expires_in !== "number") {
            return res.status(400).json({ error: `Token exchange failed (${tokenRes.status})` });
          }
          const access = String(json.access_token);
          acct.slots.codex_oauth = {
            access,
            refresh: String(json.refresh_token),
            expires: Date.now() + json.expires_in * 1000,
            accountId: getCodexAccountId(access),
            setAt: Date.now(),
          };
          break;
        }
        case "setCompany": {
          // Agent -> company (or null = unmapped, blocked). Changing it drops the agent's
          // account, model and approval selections: accounts belong to one company.
          if (Object.keys(b).some((k) => !["action", "agent", "company"].includes(k))) return res.sendStatus(400);
          if (typeof b.agent !== "string" || !kAgentId.test(b.agent) || !roster().includes(b.agent) || Object.hasOwn(kLocked, b.agent)) return res.sendStatus(400);
          if (b.company !== null && !kCompanyNames.includes(b.company)) return res.sendStatus(400);
          if (companies.get(b.agent) !== b.company) {
            delete s.assignments[b.agent];
            delete s.models[b.agent];
            delete s.apiApprovals[b.agent];
          }
          companies.set(b.agent, b.company);
          break;
        }
        case "assign": {
          const agentCompany = typeof b.agent === "string" && roster().includes(b.agent) ? companies.get(b.agent) : null;
          if (!agentCompany) return res.sendStatus(400);
          // Assignment is one optional account per provider: { OpenAI, Anthropic, Gemini },
          // each an account id or null (None). Model, role and credential fields are
          // rejected, not ignored, so no client can believe it chose one.
          const keys = Object.keys(b).filter((k) => k !== "action" && k !== "agent");
          if (!keys.includes("accounts") || keys.some((k) => !["accounts", "models", "apiApproval"].includes(k))) return res.sendStatus(400);
          const pick = b.accounts;
          if (!pick || typeof pick !== "object" || Array.isArray(pick)) return res.sendStatus(400);
          if (Object.keys(pick).some((k) => !kProviderNames.includes(k))) return res.sendStatus(400);
          const next = emptyAssignment();
          for (const p of kProviderNames) {
            const id = pick[p];
            if (id === undefined || id === null) continue;
            const a = typeof id === "string" ? s.accounts.find((x) => x.id === id) : null;
            if (!a || a.provider !== p || a.company !== agentCompany) return res.sendStatus(400);
            if (!kProviders[p].slots.some((k) => a.slots[k])) return res.sendStatus(400);
            next[p] = a.id;
          }
          // Models: primary/secondary from Available Models, secondary on a different
          // provider, each offered only when that provider has a login. null = configured model.
          let models = null;
          if (b.models !== undefined && b.models !== null) {
            const m = b.models;
            if (typeof m !== "object" || Array.isArray(m) || Object.keys(m).some((k) => !["primary", "secondary"].includes(k))) return res.sendStatus(400);
            const avail = rt ? rt.availableModels().map((x) => x.key) : [];
            const logins = new Set(companyLogins(s)[agentCompany] || []);
            const ok = (k) => typeof k === "string" && avail.includes(k) && logins.has(familyOf(k));
            const primary = m.primary || null, secondary = m.secondary || null;
            if (secondary && !primary) return res.sendStatus(400);
            if (primary && !ok(primary)) return res.sendStatus(400);
            if (secondary && (!ok(secondary) || familyOf(secondary) === familyOf(primary))) return res.sendStatus(400);
            if (primary) models = { primary, secondary };
          }
          // One-time API approval: only for an assigned account holding both a subscription
          // and an API key. true starts a 24h window (kept if already active); false ends it.
          const approvals = { ...(s.apiApprovals[b.agent] || {}) };
          if (b.apiApproval !== undefined) {
            const ap = b.apiApproval;
            if (!ap || typeof ap !== "object" || Array.isArray(ap)) return res.sendStatus(400);
            for (const [p, on] of Object.entries(ap)) {
              if (!kProviderNames.includes(p) || typeof on !== "boolean") return res.sendStatus(400);
              if (!on) { delete approvals[p]; continue; }
              const a = next[p] && s.accounts.find((x) => x.id === next[p]);
              const subSlot = kProviders[p].slots.find((k) => kSlots[k].billing === "Subscription");
              if (!a || !subSlot || !a.slots[subSlot] || !a.slots.api_key) return res.sendStatus(400);
              if (!(Date.now() - (approvals[p] || 0) < kApprovalMs)) approvals[p] = Date.now();
            }
          }
          // An approval never outlives a change of account for that provider.
          for (const p of Object.keys(approvals)) if ((s.assignments[b.agent] || {})[p] !== next[p]) delete approvals[p];
          s.assignments[b.agent] = next;
          if (models) s.models[b.agent] = models; else delete s.models[b.agent];
          if (Object.keys(approvals).length) s.apiApprovals[b.agent] = approvals; else delete s.apiApprovals[b.agent];
          break;
        }
        case "sharedDefault": {
          // One saved account per provider (or None) powers gateway-wide non-agent features.
          if (!kProviderNames.includes(b.provider) || Object.keys(b).some((k) => !["action", "provider", "account"].includes(k))) return res.sendStatus(400);
          if (b.account === null) { delete s.sharedDefaults[b.provider]; break; }
          const a = typeof b.account === "string" ? s.accounts.find((x) => x.id === b.account) : null;
          if (!a || a.provider !== b.provider || !a.slots.api_key) return res.sendStatus(400);
          s.sharedDefaults[b.provider] = a.id;
          break;
        }
        default:
          return res.sendStatus(400);
      }
      store.save(s);
      try {
        runSync(s);
      } catch {
        return res.status(500).json({ error: "Saved, but writing it to the agents' settings failed. Nothing was switched to an API key.", ...view(s, build, rt, ctx) });
      }
      return res.json({ ...view(s, build, rt, ctx), ...extra });
    } catch {
      return res.sendStatus(503);
    }
  });
  return { store, expire, runtime: rt, companies };
};

module.exports = registerPreviewAccounts;
module.exports.registerPreviewAccounts = registerPreviewAccounts;
module.exports.createStore = createStore;
module.exports.createCompanies = createCompanies;
module.exports.kCompanyNames = kCompanyNames;
