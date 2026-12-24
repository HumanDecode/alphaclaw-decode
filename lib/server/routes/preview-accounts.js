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

const kUrl = "/api/models/preview-accounts";
const kStagingService = "b07ee013-f0ce-4327-9338-a5238c6fa003";
const kStagingEnv = "8fdba460-45c5-46f4-a103-57bcd981289a";
const kOrigin = "https://humandecode-edna-staging.up.railway.app";
const kSchema = 4;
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
const kCompanies = { main: "Human Decode", luxo: "Full Beaker" };
// Fixed credential order per provider (kProviders[p].slots): subscription first, then API key.
const orderLabel = (slot) => (kSlots[slot].billing === "Subscription" ? "Subscription" : "API key");
const kProviderNames = Object.keys(kProviders);
const emptyAssignment = () => Object.fromEntries(kProviderNames.map((p) => [p, null]));

const createStore = ({ root, requireTmpfs = true }) => {
  const dir = path.join(root, "hd-models-preview-v4");
  const file = path.join(dir, "accounts");
  const older = ["v1", "v2", "v3"].map((v) => path.join(root, "hd-models-preview-" + v));
  const v2File = path.join(older[1], "accounts");
  const v3File = path.join(older[2], "accounts");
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
  const migrate = () => {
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
      return fresh;
    }
    if (!state || state.schema !== kSchema || !Array.isArray(state.accounts) || !state.assignments || typeof state.assignments !== "object") {
      throw Error("store schema mismatch");
    }
    return state;
  };
  return { load, save: writeAtomic, file, dir, older };
};

const slotView = (slot) => (slot ? { set: true, setAt: slot.setAt, ...(slot.expires ? { expires: slot.expires } : {}) } : { set: false });
const view = (s, build) => ({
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
  catalog: { providers: kProviders, slots: kSlots, companies: kCompanies },
  build,
});

const validName = (v) => typeof v === "string" && v.trim() && v.length <= 80;
const validSecret = (v) => typeof v === "string" && v.trim() && v.length <= 32768;

const registerPreviewAccounts = (app, opts = {}) => {
  const env = opts.env || process.env;
  if (!opts.force && (env.RAILWAY_SERVICE_ID !== kStagingService || env.RAILWAY_ENVIRONMENT_ID !== kStagingEnv)) return null;
  const store = createStore({ root: opts.root || "/dev/shm", requireTmpfs: opts.requireTmpfs !== false });
  const origin = opts.origin || kOrigin;
  const fetchImpl = opts.fetch || ((...a) => fetch(...a));
  const build = (env.RAILWAY_GIT_COMMIT_SHA || "local").slice(0, 7) + " · accounts-v5";
  const oauthStates = new Map(); // state -> { verifier, accountId, createdAt }
  const sweep = () => {
    const now = Date.now();
    for (const [k, v] of oauthStates) if (now - v.createdAt > kCodexOauthStateTtlMs) oauthStates.delete(k);
  };

  app.all(kUrl, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const s = store.load();
      if (req.method === "GET") return res.json(view(s, build));
      if (req.method !== "POST" || req.get("origin") !== origin || !req.is("application/json")) return res.sendStatus(403);
      const b = req.body || {};
      const acct = typeof b.id === "string" ? s.accounts.find((a) => a.id === b.id) : null;
      const extra = {};
      switch (b.action) {
        case "create": {
          if (!Object.values(kCompanies).includes(b.company) || !Object.hasOwn(kProviders, b.provider) || !validName(b.name)) return res.sendStatus(400);
          const id = crypto.randomUUID();
          s.accounts.push({ id, name: b.name.trim(), company: b.company, provider: b.provider, slots: {} });
          extra.created = id;
          break;
        }
        case "remove": {
          if (!acct) return res.sendStatus(404);
          s.accounts = s.accounts.filter((a) => a !== acct);
          // Removing an account sets that provider back to None for any agent using it.
          for (const row of Object.values(s.assignments)) {
            if (row[acct.provider] === acct.id) row[acct.provider] = null;
          }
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
        case "assign": {
          if (!Object.hasOwn(kCompanies, b.agent)) return res.sendStatus(400);
          // Assignment is one optional account per provider: { OpenAI, Anthropic, Gemini },
          // each an account id or null (None). Model, role and credential fields are
          // rejected, not ignored, so no client can believe it chose one.
          const keys = Object.keys(b).filter((k) => k !== "action" && k !== "agent");
          if (keys.length !== 1 || keys[0] !== "accounts") return res.sendStatus(400);
          const pick = b.accounts;
          if (!pick || typeof pick !== "object" || Array.isArray(pick)) return res.sendStatus(400);
          if (Object.keys(pick).some((k) => !kProviderNames.includes(k))) return res.sendStatus(400);
          const next = emptyAssignment();
          for (const p of kProviderNames) {
            const id = pick[p];
            if (id === undefined || id === null) continue;
            const a = typeof id === "string" ? s.accounts.find((x) => x.id === id) : null;
            if (!a || a.provider !== p || a.company !== kCompanies[b.agent]) return res.sendStatus(400);
            if (!kProviders[p].slots.some((k) => a.slots[k])) return res.sendStatus(400);
            next[p] = a.id;
          }
          s.assignments[b.agent] = next;
          break;
        }
        default:
          return res.sendStatus(400);
      }
      store.save(s);
      return res.json({ ...view(s, build), ...extra });
    } catch {
      return res.sendStatus(503);
    }
  });
  return { store };
};

module.exports = registerPreviewAccounts;
module.exports.registerPreviewAccounts = registerPreviewAccounts;
module.exports.createStore = createStore;
