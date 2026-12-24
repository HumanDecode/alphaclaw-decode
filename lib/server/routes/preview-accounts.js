// Staging-only provider account bundles (Kevin Telegram 758).
// A named account (name, company, provider) holds a fixed set of credential slots:
//   OpenAI:    api_key + codex_oauth
//   Anthropic: api_key + setup_token
//   Gemini:    api_key
// Slots are set, replaced and cleared independently. Secrets never leave the server:
// responses expose only "set" booleans and timestamps. Codex OAuth tokens are written
// only into the named account's slot; this module never touches authProfiles, the
// gateway's own Codex profile, openclaw.json or onAuthChanged.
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
const kSchema = 2;
const kTmpfs = 0x01021994;

const kSlots = {
  api_key: { label: "API key", billing: "Metered", entry: "secret" },
  codex_oauth: { label: "Codex OAuth", billing: "Subscription", entry: "oauth" },
  setup_token: { label: "Setup token", billing: "Subscription", entry: "secret" },
};
const kProviders = {
  OpenAI: { slots: ["codex_oauth", "api_key"], models: ["GPT-5", "GPT-5 mini"] },
  Anthropic: { slots: ["setup_token", "api_key"], models: ["Claude Sonnet", "Claude Opus"] },
  Gemini: { slots: ["api_key"], models: ["Gemini Pro", "Gemini Flash"] },
};
const kCompanies = { main: "Human Decode", luxo: "Full Beaker" };
// Subscription credential first; API key only when chosen explicitly.
const defaultCredential = (provider) => kProviders[provider].slots[0];
const providerOf = (model) => Object.keys(kProviders).find((p) => kProviders[p].models.includes(model));

const createStore = ({ root, requireTmpfs = true }) => {
  const dir = path.join(root, "hd-models-preview-v2");
  const file = path.join(dir, "accounts");
  const legacyDir = path.join(root, "hd-models-preview-v1");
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
  // One-time guard: create v2 exactly once (wx). An existing v2 store is never rewritten
  // on load; an unrecognised schema stops the route instead of being overwritten.
  // The v1 single-credential store is reset (removed) only while v2 is first created.
  const load = () => {
    ensureDir();
    let raw;
    try {
      raw = fs.readFileSync(file, "utf8");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      const fresh = { schema: kSchema, accounts: [], pairs: {} };
      fs.writeFileSync(file, JSON.stringify(fresh), { flag: "wx", mode: 0o600 });
      fs.rmSync(legacyDir, { recursive: true, force: true });
      return fresh;
    }
    const state = JSON.parse(raw);
    if (!state || state.schema !== kSchema || !Array.isArray(state.accounts) || typeof state.pairs !== "object") {
      throw Error("store schema mismatch");
    }
    return state;
  };
  return { load, save: writeAtomic, file, dir, legacyDir };
};

const slotView = (slot) => (slot ? { set: true, setAt: slot.setAt, ...(slot.expires ? { expires: slot.expires } : {}) } : { set: false });
const view = (s, build) => ({
  accounts: s.accounts.map(({ id, name, company, provider, slots }) => ({
    id,
    name,
    company,
    provider,
    slots: Object.fromEntries(kProviders[provider].slots.map((k) => [k, slotView(slots[k])])),
  })),
  pairs: Object.fromEntries(
    Object.entries(s.pairs).map(([agent, pair]) => [
      agent,
      Object.fromEntries(
        ["primary", "secondary"].map((role) => {
          const r = pair[role];
          const acct = s.accounts.find((a) => a.id === r.account);
          return [role, { ...r, ready: !!acct?.slots[r.credential] }];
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
  const build = (env.RAILWAY_GIT_COMMIT_SHA || "local").slice(0, 7) + " · accounts-v3";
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
          for (const [agent, pair] of Object.entries(s.pairs)) {
            if (pair.primary.account === acct.id || pair.secondary.account === acct.id) delete s.pairs[agent];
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
          const pick = (r) => {
            if (!r || typeof r !== "object") return null;
            const a = s.accounts.find((x) => x.id === r.account && x.company === kCompanies[b.agent]);
            if (!a || providerOf(r.model) !== a.provider) return null;
            const credential = r.credential || defaultCredential(a.provider);
            if (!kProviders[a.provider].slots.includes(credential) || !a.slots[credential]) return null;
            return { model: r.model, account: a.id, provider: a.provider, credential };
          };
          const primary = pick(b.primary), secondary = pick(b.secondary);
          if (!primary || !secondary || primary.provider === secondary.provider) return res.sendStatus(400);
          s.pairs[b.agent] = { primary, secondary };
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
