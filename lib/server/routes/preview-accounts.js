// Staging-only provider account bundles (Kevin Telegram 758, 763).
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

const kUrl = "/api/models/preview-accounts";
const kStagingService = "b07ee013-f0ce-4327-9338-a5238c6fa003";
const kStagingEnv = "8fdba460-45c5-46f4-a103-57bcd981289a";
const kOrigin = "https://humandecode-edna-staging.up.railway.app";
const kSchema = 6;
const kTmpfs = 0x01021994;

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
// persisted server-side in a non-secret file on /data (survives redeploys, unlike the
// tmpfs account store). main is fixed to Human Decode: it owns the shared store.
const kCompanyNames = ["Human Decode", "Full Beaker", "Clover", "Honeycomb"];
const kDefaultCompanies = { main: "Human Decode", luxo: "Full Beaker" };
const kLocked = { main: "Human Decode" };
const kAgentId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const createCompanies = ({ file }) => {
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

const createStore = ({ root, requireTmpfs = true, onFresh = () => {} }) => {
  const dir = path.join(root, "hd-models-preview-v6");
  const file = path.join(dir, "accounts");
  const older = ["v1", "v2", "v3", "v4", "v5"].map((v) => path.join(root, "hd-models-preview-" + v));
  const v5File = path.join(older[4], "accounts");
  const v2File = path.join(older[1], "accounts");
  const v3File = path.join(older[2], "accounts");
  const v4File = path.join(older[3], "accounts");
  const ensureDir = () => {
    if (requireTmpfs && fs.statfsSync(root).type !== kTmpfs) throw Error("store not on tmpfs");
    fs.mkdirSync(dir, { mode: 0o700, recursive: true });
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) throw Error("unsafe store dir");
  };
  const writeAtomic = (state) => {
    const tmp = path.join(dir, crypto.randomUUID());
    try {
      fs.writeFileSync(tmp, JSON.stringify(state), { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  };
  const readJson = (f) => {
    try {
      return JSON.parse(fs.readFileSync(f, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return undefined;
      throw e;
    }
  };
  // v3 (or v2) -> v4: keep accounts and slots as-is. Each saved primary/secondary pair
  // becomes that provider's account; the model choice and any credential choice are
  // dropped. Providers without a saved account start as None. A malformed older store
  // stops instead of being guessed at.
  // v4 -> v5: accounts and per-provider assignments kept as-is; model selections, API
  // approvals and shared features start empty (agents keep their configured models).
  // v5 -> v6 (Telegram 790): the per-feature picker becomes one default account per
  // provider. A v5 feature choice becomes that account's provider default (first wins).
  const migrate = () => {
    const v5 = readJson(v5File);
    if (v5 !== undefined) {
      if (!v5 || v5.schema !== 5 || !Array.isArray(v5.accounts) || !v5.assignments || !v5.models || !v5.apiApprovals || !v5.shared) throw Error("v5 store schema mismatch");
      const sharedDefaults = {};
      for (const f of ["Embeddings", "TTS"]) {
        const a = v5.accounts.find((x) => x.id === v5.shared[f]);
        if (a && !sharedDefaults[a.provider]) sharedDefaults[a.provider] = a.id;
      }
      return { schema: kSchema, accounts: v5.accounts, assignments: v5.assignments, models: v5.models, apiApprovals: v5.apiApprovals, sharedDefaults };
    }
    const v4 = readJson(v4File);
    if (v4 !== undefined) {
      if (!v4 || v4.schema !== 4 || !Array.isArray(v4.accounts) || !v4.assignments || typeof v4.assignments !== "object") throw Error("v4 store schema mismatch");
      return { schema: kSchema, accounts: v4.accounts, assignments: v4.assignments, models: {}, apiApprovals: {}, sharedDefaults: {} };
    }
    return { ...migrateOld(), models: {}, apiApprovals: {}, sharedDefaults: {} };
  };
  const migrateOld = () => {
    const v3 = readJson(v3File);
    const old = v3 !== undefined ? v3 : readJson(v2File);
    if (old === undefined) return { schema: kSchema, accounts: [], assignments: {} };
    const want = v3 !== undefined ? 3 : 2;
    if (!old || old.schema !== want || !Array.isArray(old.accounts) || !old.pairs || typeof old.pairs !== "object") {
      throw Error("v" + want + " store schema mismatch");
    }
    const assignments = {};
    for (const [agent, pair] of Object.entries(old.pairs)) {
      const next = emptyAssignment();
      for (const role of ["primary", "secondary"]) {
        const r = pair && pair[role];
        const a = r && old.accounts.find((x) => x.id === r.account && x.provider === r.provider);
        if (a && Object.hasOwn(next, a.provider)) next[a.provider] = a.id;
      }
      assignments[agent] = next;
    }
    return { schema: kSchema, accounts: old.accounts, assignments };
  };
  // One-time guard: create v4 exactly once (wx). An existing v4 store is never rewritten
  // on load or restart; an unrecognised schema stops the route instead of being
  // overwritten. Older stores are migrated, and v1/v2/v3 removed, only while v4 is created.
  const load = () => {
    ensureDir();
    const state = readJson(file);
    if (state === undefined) {
      const fresh = migrate();
      fs.writeFileSync(file, JSON.stringify(fresh), { flag: "wx", mode: 0o600 });
      for (const d of older) fs.rmSync(d, { recursive: true, force: true });
      onFresh(fresh);
      return fresh;
    }
    if (!state || state.schema !== kSchema || !Array.isArray(state.accounts) || !state.assignments || typeof state.assignments !== "object" || !state.models || !state.apiApprovals || !state.sharedDefaults) {
      throw Error("store schema mismatch");
    }
    return state;
  };
  return { load, save: writeAtomic, file, dir, older };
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
  if (!opts.force && (env.RAILWAY_SERVICE_ID !== kStagingService || env.RAILWAY_ENVIRONMENT_ID !== kStagingEnv)) return null;
  const companies = opts.companies || createCompanies({ file: path.join(opts.dataDir || "/data", ".hd-preview-companies-v1.json") });
  const rt = opts.runtime === false ? null : opts.runtime || createRuntime({ openclawDir: opts.openclawDir || "/data/.openclaw", dataDir: opts.dataDir || "/data", agents: opts.agents, companyOf: (a) => companies.get(a) });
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
  // A freshly created store (first start, or tmpfs wiped by a redeploy) is the source of
  // truth: managed profiles and selections not in it are removed from the runtime.
  const store = createStore({ root: opts.root || "/dev/shm", requireTmpfs: opts.requireTmpfs !== false, onFresh: (st) => { try { runSync(st); } catch {} } });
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
  const origin = opts.origin || kOrigin;
  const fetchImpl = opts.fetch || ((...a) => fetch(...a));
  const build = (env.RAILWAY_GIT_COMMIT_SHA || "local").slice(0, 7) + " · accounts-v8";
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
      if (req.method !== "POST" || req.get("origin") !== origin || !req.is("application/json")) return res.sendStatus(403);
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
        return res.status(500).json({ error: "Saved, but applying it to the agents failed. Nothing was switched to an API key.", ...view(s, build, rt, ctx) });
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
