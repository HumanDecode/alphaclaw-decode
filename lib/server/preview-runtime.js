// Runtime wiring for provider accounts (Kevin Telegram 774, 780, 783, 786/787, 811/813).
// No instance-specific rules: the same code runs on every instance that deploys this build.
// Materializes each company-mapped agent's model selection and preferred provider accounts
// into that agent's OpenClaw config and its own SQLite auth profile store.
//
// Rules (interim stop-and-ask, Kevin's final decision pending):
// - Subscription credential first. When an account has a subscription credential, its API
//   key is NOT materialized, so exhaustion, rate limits or outages stop the run instead of
//   switching to metered billing. The API key is used only when the account has no
//   subscription credential, or while Kevin's explicit one-time UI approval is active.
// - Every managed provider gets an explicit per-agent auth order, written in the same
//   SQLite transaction as its profiles. OpenClaw expands a stale explicit order (all ordered
//   profiles missing) to every stored profile, so the order and profiles never diverge.
// - Agents read through main's (Edna's) shared auth store. Telegram 800: every agent on the
//   roster (openclaw.json agents.entries) is managed. A non-main agent without an account for
//   a provider gets an explicit block order for it (blockId, see below), always, so neither
//   main's accounts nor gateway logins can be selected through read-through. An agent with no
//   company gets block orders for anthropic, openai and google and no account profiles,
//   whatever the account store holds for it. Accounts must belong to the agent's company.
// - Telegram 811/813: an auth order does not stop every runtime (the Codex harness can
//   fall back to its own account), so an agent with no company is also pinned to a model
//   that no provider serves (kBlockedModel, no fallbacks, override allow list of only that
//   model). Every run then fails before any provider is selected, with an error that names
//   the fix. Its configured model and override policy come back when a company is set.
// - Shared store layouts: legacy instances keep the gateway's shared auth store in main's
//   agent database; current OpenClaw keeps it in state/openclaw.sqlite (config_machine_state
//   authProfiles.store/state). Isolation never depends on which one holds the logins: every
//   non-main agent gets explicit orders in its own store, which take precedence over the
//   shared order in both layouts.
// - Effective model = the agent's selection, else its configured model (the baseline).
// - Shared features (Telegram 790): each provider may mark one saved account as the
//   default for gateway-wide non-agent features. Its API key is referenced only from each
//   feature's own key setting through a file SecretRef outside the Git-tracked state dir,
//   never through models.providers.<id>.apiKey, '<provider>:default' profiles or env, so it
//   never enters agent credential resolution or fallback.
// Baseline values (non-secret) are recorded once (wx) and never overwritten.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { assertInstanceOwner, InstanceGuardError } = require("./provider-accounts-instance");

const kManaged = /:hdp-[0-9a-f]{8}-(sub|api|none)$/;
// Telegram 811/813: OpenClaw drops an empty per-agent order when it loads the store, and an
// order whose profiles are all missing expands to every stored profile, so neither blocks
// inherited logins. A blocked provider therefore gets an explicit order holding one present
// but unusable profile (an expired token with no secret). It resolves to no credential in
// both shared-store layouts and is never sent: an expired token is not eligible.
const blockId = (pid) => pid + ":hdp-00000000-none";
const blockProfile = (pid) => ({ type: "token", provider: pid, token: "no-account-assigned", expires: 1 });
const kProviderIds = { OpenAI: "openai", Anthropic: "anthropic", Gemini: "google" };
const kSubSlot = { OpenAI: "codex_oauth", Anthropic: "setup_token", Gemini: null };
const kApprovalMs = 24 * 60 * 60 * 1000;
const kBlockedModel = "no-company/assign-a-company-to-this-agent-in-alphaclaw";
const kBlockedPolicy = { allow: [kBlockedModel] };
// Feature -> providers (in precedence order) whose default account can power it through a
// dedicated key setting. STT (media understanding) resolves only through provider auth in
// OpenClaw 2026.12.15 (profiles, env, models.providers.<id>.apiKey), the same chain as agent
// chat, so it stays off rather than being forced. Image generation is out of scope (793).
const kFeatures = {
  Embeddings: { providers: ["OpenAI", "Gemini"], wired: true, setting: "memory.search.remote.apiKey" },
  TTS: { providers: ["OpenAI", "Gemini"], wired: true, setting: "tts.providers.<id>.apiKey" },
  WebSearch: { providers: ["Gemini"], wired: true, setting: "plugins.entries.google.config.webSearch.apiKey" },
  STT: { providers: [], wired: false, setting: null },
};
const kTtsIds = { OpenAI: "openai", Gemini: "google" };
const kEmbedIds = { OpenAI: "openai", Gemini: "gemini" };

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const profileId = (provider, acct, kind) => kProviderIds[provider] + ":hdp-" + acct.id.replace(/-/g, "").slice(0, 8) + "-" + kind;
const familyOf = (modelKey) => {
  const p = String(modelKey || "").split("/")[0];
  if (p === "openai" || p === "openai-codex") return "OpenAI";
  if (p === "anthropic") return "Anthropic";
  if (p === "google" || p === "gemini" || p.startsWith("google-")) return "Gemini";
  return p || null;
};

const kAgentId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

// agents: array, function returning the roster, or omitted (roster = openclaw.json
// agents.entries). companyOf(agent) -> company name or null (unmapped); omitted = all mapped.
const createRuntime = ({ openclawDir, dataDir, agents, companyOf, now = () => Date.now() }) => {
  // Incident 2026-12-25 (Telegram 834): no default paths, and every write is refused unless
  // this process is the declared AlphaClaw server of the instance that owns these paths.
  if (!openclawDir || !dataDir) throw new InstanceGuardError("explicit dataDir and openclawDir are required");
  const guard = () => assertInstanceOwner({ dataDir, openclawDir });
  const cfgPath = path.join(openclawDir, "openclaw.json");
  const baselinePath = path.join(dataDir, ".hd-preview-runtime-v1.json");
  const agentBaselineDir = path.join(dataDir, ".hd-preview-runtime-agents-v1");
  const secretsDir = path.join(dataDir, ".hd-preview-secrets");
  const secretsPath = path.join(secretsDir, "shared.json");
  const dbPath = (agent) => path.join(openclawDir, "agents", agent, "agent", "openclaw-agent.sqlite");
  const stateDbPath = path.join(openclawDir, "state", "openclaw.sqlite");
  // The gateway's shared auth store: state/openclaw.sqlite when OpenClaw has moved it there,
  // otherwise main's own agent database (legacy layout). Read-only; never written here.
  const readShared = () => {
    if (fs.existsSync(stateDbPath)) {
      let db;
      try {
        db = new DatabaseSync(stateDbPath, { readOnly: true });
        const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='config_machine_state'").get();
        if (has) {
          const s = db.prepare("SELECT value_json FROM config_machine_state WHERE state_key = ?").get("authProfiles.store");
          const t = db.prepare("SELECT value_json FROM config_machine_state WHERE state_key = ?").get("authProfiles.state");
          if (s || t) return { layout: "state-db", profiles: (s && JSON.parse(s.value_json).profiles) || {}, order: (t && JSON.parse(t.value_json).order) || undefined };
        }
      } catch {} finally { try { db && db.close(); } catch {} }
    }
    const st = readState("main");
    return { layout: "main-agent", profiles: (st && st.profiles) || {}, order: st ? st.order : undefined };
  };

  const readCfg = () => JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const listAgents = () => {
    let list;
    if (typeof agents === "function") list = agents();
    else if (Array.isArray(agents)) list = agents;
    else {
      try { list = Object.keys(readCfg().agents?.entries || {}); } catch { list = []; }
    }
    list = list.filter((a) => kAgentId.test(a));
    // main first: it owns the shared store other agents read through.
    return ["main", ...list.filter((a) => a !== "main")];
  };
  const companyFor = (agent) => (companyOf ? companyOf(agent) || null : true);
  const writeCfg = (cfg) => fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const readState = (agent) => {
    const file = dbPath(agent);
    if (!fs.existsSync(file)) return null;
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const s = db.prepare("SELECT store_json FROM auth_profile_store WHERE store_key = ?").get("primary");
      const t = db.prepare("SELECT state_json FROM auth_profile_state WHERE state_key = ?").get("primary");
      return { profiles: (s && JSON.parse(s.store_json).profiles) || {}, order: (t && JSON.parse(t.state_json).order) || undefined };
    } finally {
      db.close();
    }
  };
  // Read-modify-write inside one IMMEDIATE transaction so the gateway's own usage-stat
  // writes are not lost and profiles plus order land together.
  const mutateStore = (agent, fn) => {
    const file = dbPath(agent);
    if (!fs.existsSync(file)) throw Error("agent store missing: " + agent);
    const db = new DatabaseSync(file);
    try {
      db.exec("BEGIN IMMEDIATE");
      const s = db.prepare("SELECT store_json FROM auth_profile_store WHERE store_key = ?").get("primary");
      const t = db.prepare("SELECT state_json FROM auth_profile_state WHERE state_key = ?").get("primary");
      const store = s ? JSON.parse(s.store_json) : { version: 1, profiles: {} };
      const state = t ? JSON.parse(t.state_json) : { version: 1 };
      store.profiles = store.profiles || {};
      const before = JSON.stringify([store, state]);
      fn(store, state);
      if (JSON.stringify([store, state]) !== before) {
        const ts = now();
        db.prepare("INSERT INTO auth_profile_store (store_key, store_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(store_key) DO UPDATE SET store_json = excluded.store_json, updated_at = excluded.updated_at").run("primary", JSON.stringify(store), ts);
        db.prepare("INSERT INTO auth_profile_state (state_key, state_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(state_key) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at").run("primary", JSON.stringify(state), ts);
      }
      db.exec("COMMIT");
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch {}
      throw e;
    } finally {
      db.close();
    }
  };

  // One-time guard: the baseline is captured exactly once (wx) and never rewritten.
  const baseline = () => {
    guard();
    try {
      return JSON.parse(fs.readFileSync(baselinePath, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const cfg = readCfg();
    const b = { schema: 1, capturedAt: now(), agents: {}, tts: clone(cfg.tts) ?? null, memorySearch: clone(cfg.memory?.search) ?? null, secretsProvider: clone(cfg.secrets?.providers?.hdpreview) ?? null, googleWebSearch: clone(cfg.plugins?.entries?.google?.config?.webSearch) ?? null };
    for (const a of listAgents()) {
      const st = readState(a);
      const order = {};
      for (const pid of Object.values(kProviderIds)) order[pid] = st && st.order && Object.hasOwn(st.order, pid) ? st.order[pid] : null;
      b.agents[a] = { model: clone(cfg.agents?.entries?.[a]?.model) ?? null, order };
    }
    fs.writeFileSync(baselinePath, JSON.stringify(b), { flag: "wx", mode: 0o600 });
    return b;
  };
  // Agents added to management after the v1 baseline (Telegram 800) get their own one-time
  // (wx) baseline, captured before this module first writes to them.
  const agentBaseline = (b, agent) => {
    if (b.agents[agent]) return b.agents[agent];
    if (!kAgentId.test(agent)) throw Error("bad agent id");
    const file = path.join(agentBaselineDir, agent + ".json");
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const cfg = readCfg();
    const st = readState(agent);
    const order = {};
    for (const pid of Object.values(kProviderIds)) order[pid] = st && st.order && Object.hasOwn(st.order, pid) ? st.order[pid] : null;
    const cur = clone(cfg.agents?.entries?.[agent]?.model) ?? null;
    const rec = { schema: 1, capturedAt: now(), model: cur && cur.primary === kBlockedModel ? null : cur, order };
    fs.mkdirSync(agentBaselineDir, { mode: 0o700, recursive: true });
    try {
      fs.writeFileSync(file, JSON.stringify(rec), { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code === "EEXIST") return JSON.parse(fs.readFileSync(file, "utf8"));
      throw e;
    }
    return rec;
  };

  // The agent's own model override policy before it was first blocked; captured once (wx).
  const policyBaseline = (agent, entry) => {
    if (!kAgentId.test(agent)) throw Error("bad agent id");
    const file = path.join(agentBaselineDir, agent + ".policy.json");
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const rec = { schema: 1, capturedAt: now(), modelPolicy: same(entry.modelPolicy, kBlockedPolicy) ? null : clone(entry.modelPolicy) ?? null };
    fs.mkdirSync(agentBaselineDir, { mode: 0o700, recursive: true });
    try {
      fs.writeFileSync(file, JSON.stringify(rec), { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code === "EEXIST") return JSON.parse(fs.readFileSync(file, "utf8"));
      throw e;
    }
    return rec;
  };

  const approvalActive = (s, agent, provider) => {
    const at = s.apiApprovals?.[agent]?.[provider];
    return typeof at === "number" && now() - at < kApprovalMs;
  };

  // Desired per-agent profiles and order, from the account store only.
  const plan = (s) => {
    const out = {};
    for (const agent of listAgents()) {
      const company = companyFor(agent);
      // Unmapped: nothing from the account store applies, whatever it holds.
      const row = company ? s.assignments?.[agent] || {} : {};
      const profiles = {};
      const order = {};
      for (const [provider, pid] of Object.entries(kProviderIds)) {
        const found = row[provider] ? s.accounts.find((a) => a.id === row[provider]) : null;
        const acct = found && (company === true || found.company === company) ? found : null;
        if (!acct) {
          // main keeps its own gateway logins; every other agent is blocked for this provider.
          if (agent === "main") { order[pid] = undefined; continue; }
          profiles[blockId(pid)] = blockProfile(pid);
          order[pid] = [blockId(pid)];
          continue;
        }
        const ids = [];
        const subSlot = kSubSlot[provider];
        const sub = subSlot && acct.slots[subSlot];
        if (sub) {
          const id = profileId(provider, acct, "sub");
          profiles[id] = provider === "OpenAI"
            ? { type: "oauth", provider: pid, access: sub.access, refresh: sub.refresh, expires: sub.expires, ...(sub.accountId ? { accountId: sub.accountId } : {}) }
            : { type: "token", provider: pid, token: sub.secret };
          ids.push(id);
        }
        const api = acct.slots.api_key;
        if (api && (!sub || approvalActive(s, agent, provider))) {
          const id = profileId(provider, acct, "api");
          profiles[id] = { type: "api_key", provider: pid, key: api.secret };
          ids.push(id);
        }
        order[pid] = ids;
      }
      out[agent] = { profiles, order, company };
    }
    return out;
  };

  const sync = (s) => {
    guard();
    const b = baseline();
    const desired = plan(s);
    const roster = Object.keys(desired);
    const missingStores = [];
    for (const agent of roster) {
      const d = desired[agent];
      const ab = agentBaseline(b, agent);
      // A missing store cannot hold a block; report it instead of failing every agent.
      if (!fs.existsSync(dbPath(agent))) { missingStores.push(agent); continue; }
      mutateStore(agent, (store, state) => {
        for (const id of Object.keys(store.profiles)) if (kManaged.test(id) && !d.profiles[id]) delete store.profiles[id];
        // Env-derived '<provider>:default' API keys are not account-managed; remove them.
        for (const pid of Object.values(kProviderIds)) {
          const p = store.profiles[pid + ":default"];
          if (p && p.type === "api_key") delete store.profiles[pid + ":default"];
        }
        Object.assign(store.profiles, d.profiles);
        const order = { ...(state.order || {}) };
        for (const pid of Object.values(kProviderIds)) {
          if (d.order[pid]) order[pid] = d.order[pid];
          else if (agent !== "main") order[pid] = [blockId(pid)];
          else if (ab.order[pid] !== null) order[pid] = ab.order[pid];
          else delete order[pid];
        }
        if (Object.keys(order).length) state.order = order; else delete state.order;
      });
    }
    // Models and shared features in openclaw.json; write only on change.
    const cfg = readCfg();
    const before = JSON.stringify(cfg);
    for (const agent of roster) {
      const entry = cfg.agents?.entries?.[agent];
      if (!entry) continue;
      const ab = agentBaseline(b, agent);
      if (!desired[agent].company) {
        // No company: no runtime can start a turn for this agent (see kBlockedModel).
        policyBaseline(agent, entry);
        entry.model = { primary: kBlockedModel, fallbacks: [] };
        entry.modelPolicy = clone(kBlockedPolicy);
        continue;
      }
      if (same(entry.modelPolicy, kBlockedPolicy)) {
        const pb = policyBaseline(agent, entry);
        if (pb.modelPolicy !== null) entry.modelPolicy = clone(pb.modelPolicy);
        else delete entry.modelPolicy;
      }
      const sel = s.models?.[agent];
      if (sel && sel.primary) entry.model = { primary: sel.primary, fallbacks: sel.secondary ? [sel.secondary] : [] };
      else if (ab.model !== null) entry.model = clone(ab.model);
      else delete entry.model;
    }
    const secrets = {};
    const ref = (id) => ({ source: "file", provider: "hdpreview", id: "/" + id });
    const def = (provider) => {
      const id = s.sharedDefaults?.[provider];
      const acct = id ? s.accounts.find((a) => a.id === id && a.provider === provider) : null;
      return acct && acct.slots.api_key ? acct : null;
    };
    const pick = (feature) => kFeatures[feature].providers.find((p) => def(p)) || null;
    const use = (provider) => { const key = provider.toLowerCase(); secrets[key] = def(provider).slots.api_key.secret; return ref(key); };
    const ttsP = pick("TTS");
    if (ttsP) {
      const pid = kTtsIds[ttsP];
      const bp = (b.tts && b.tts.providers) || {};
      cfg.tts = { ...(clone(b.tts) || {}), provider: pid, providers: { ...clone(bp), [pid]: { ...(clone(bp[pid]) || {}), apiKey: use(ttsP) } } };
    } else if (b.tts !== null) cfg.tts = clone(b.tts);
    else delete cfg.tts;
    const embP = pick("Embeddings");
    cfg.memory = cfg.memory || {};
    if (embP) {
      cfg.memory.search = { ...(clone(b.memorySearch) || {}), provider: kEmbedIds[embP], remote: { ...(clone(b.memorySearch && b.memorySearch.remote) || {}), apiKey: use(embP) } };
    } else if (b.memorySearch !== null) cfg.memory.search = clone(b.memorySearch);
    else delete cfg.memory.search;
    if (!Object.keys(cfg.memory).length) delete cfg.memory;
    // 0.10.2: account-managed env keys leave the gateway env, so an agent-level memory
    // override that still points at one through an env SecretRef would break. Point it at the
    // shared embeddings ref instead (HD production: main's override uses env OPENAI_API_KEY).
    const sharedEmbRef = cfg.memory?.search?.remote?.apiKey;
    const envRefs = [];
    for (const [agent, entry] of Object.entries(cfg.agents?.entries || {})) {
      const k = entry?.memory?.search?.remote?.apiKey;
      if (k && typeof k === "object" && k.source === "env" && Object.hasOwn(kAccountManagedEnv, k.id)) {
        if (sharedEmbRef && sharedEmbRef.provider === "hdpreview") {
          entry.memory.search.remote.apiKey = clone(sharedEmbRef);
          if (!entry.memory.search.provider && cfg.memory.search.provider) entry.memory.search.provider = cfg.memory.search.provider;
        } else envRefs.push("agents.entries." + agent + ".memory.search.remote.apiKey");
      }
    }
    const wsP = pick("WebSearch");
    const setPath = (obj, keys, val) => { let o = obj; for (const k of keys.slice(0, -1)) { o[k] = o[k] && typeof o[k] === "object" ? o[k] : {}; o = o[k]; } if (val === undefined) delete o[keys[keys.length - 1]]; else o[keys[keys.length - 1]] = val; };
    const prune = (obj, keys) => { for (let i = keys.length; i > 0; i--) { const parent = keys.slice(0, i - 1).reduce((o, k) => (o ? o[k] : undefined), obj); const k = keys[i - 1]; if (parent && parent[k] && typeof parent[k] === "object" && !Object.keys(parent[k]).length) delete parent[k]; } };
    const wsKeys = ["plugins", "entries", "google", "config", "webSearch"];
    if (wsP) setPath(cfg, wsKeys, { ...(clone(b.googleWebSearch) || {}), apiKey: use(wsP) });
    else setPath(cfg, wsKeys, b.googleWebSearch !== null ? clone(b.googleWebSearch) : undefined);
    prune(cfg, wsKeys);
    if (Object.keys(secrets).length) {
      writeSecrets(secrets);
      cfg.secrets = cfg.secrets || {};
      cfg.secrets.providers = { ...(cfg.secrets.providers || {}), hdpreview: { source: "file", path: secretsPath, mode: "json" } };
    } else {
      // Config drops the refs first; the file is removed only after the config is written,
      // so the gateway never sees a ref to a missing file.
      if (cfg.secrets?.providers) {
        if (b.secretsProvider !== null) cfg.secrets.providers.hdpreview = clone(b.secretsProvider);
        else delete cfg.secrets.providers.hdpreview;
        if (!Object.keys(cfg.secrets.providers).length) delete cfg.secrets.providers;
        if (!Object.keys(cfg.secrets).length) delete cfg.secrets;
      }
    }
    if (JSON.stringify(cfg) !== before) writeCfg(cfg);
    if (!Object.keys(secrets).length) fs.rmSync(secretsPath, { force: true });
    // Any remaining env SecretRef to an account-managed key is reported (it would not resolve).
    const scan = (o, p) => { if (!o || typeof o !== "object") return; if (o.source === "env" && Object.hasOwn(kAccountManagedEnv, o.id)) envRefs.push(p); for (const [k, v] of Object.entries(o)) scan(v, p ? p + "." + k : k); };
    scan(cfg, "");
    return { syncedAt: now(), missingStores, envRefs: [...new Set(envRefs)] };
  };

  // Private regular file, single hard link: write a fresh inode and rename over.
  const writeSecrets = (obj) => {
    fs.mkdirSync(secretsDir, { mode: 0o700, recursive: true });
    const st = fs.lstatSync(secretsDir);
    if (!st.isDirectory() || st.mode & 0o077) throw Error("unsafe secrets dir");
    const next = JSON.stringify(obj);
    try {
      if (fs.readFileSync(secretsPath, "utf8") === next) return;
    } catch {}
    const tmp = path.join(secretsDir, "." + crypto.randomUUID());
    try {
      fs.writeFileSync(tmp, next, { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, secretsPath);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  };

  // Non-secret runtime summary for the UI and verification: models from openclaw.json,
  // per-agent order and managed profile ids/types from each agent's own store.
  const summary = () => {
    let cfg = {};
    try { cfg = readCfg(); } catch {}
    let b = null;
    try { b = JSON.parse(fs.readFileSync(baselinePath, "utf8")); } catch {}
    const agentsOut = {};
    for (const agent of listAgents()) {
      const st = readState(agent);
      const entry = cfg.agents?.entries?.[agent];
      let ab = b && b.agents[agent];
      if (b && !ab) { try { ab = JSON.parse(fs.readFileSync(path.join(agentBaselineDir, agent + ".json"), "utf8")); } catch {} }
      const company = companyFor(agent);
      agentsOut[agent] = {
        company: company === true ? null : company,
        mapped: !!company,
        blocked: !!(entry && entry.model && entry.model.primary === kBlockedModel),
        storeMissing: !st,
        model: entry ? clone(entry.model) ?? null : null,
        configuredModel: ab ? ab.model ?? null : entry ? clone(entry.model) ?? null : null,
        defaultModel: clone(cfg.agents?.defaults?.model) ?? null,
        order: st ? Object.fromEntries(Object.values(kProviderIds).map((pid) => [pid, st.order && Object.hasOwn(st.order, pid) ? st.order[pid] : null])) : null,
        profiles: st ? Object.entries(st.profiles).map(([id, p]) => ({ id, type: p.type, provider: p.provider, managed: kManaged.test(id) })) : null,
      };
    }
    const shared = {
      tts: cfg.tts ? { provider: cfg.tts.provider ?? null, ref: Object.entries(cfg.tts.providers || {}).filter(([, v]) => v && v.apiKey && v.apiKey.provider === "hdpreview").map(([k]) => k) } : null,
      embeddings: cfg.memory?.search ? { provider: cfg.memory.search.provider ?? null, ref: cfg.memory.search.remote?.apiKey?.provider === "hdpreview" } : null,
      webSearch: cfg.plugins?.entries?.google?.config?.webSearch?.apiKey?.provider === "hdpreview" ? { provider: "gemini", ref: true } : null,
      secretsFile: fs.existsSync(secretsPath),
    };
    return { agents: agentsOut, shared, sharedStoreLayout: readShared().layout, blockedModel: kBlockedModel, baselineCapturedAt: b ? b.capturedAt : null };
  };

  const availableModels = () => {
    let cfg = {};
    try { cfg = readCfg(); } catch {}
    return Object.keys(cfg.agents?.defaults?.models || {}).map((key) => ({ key, provider: familyOf(key), alias: cfg.agents.defaults.models[key]?.alias || null }));
  };
  // Provider families with a gateway login in the shared store (either layout) or main's
  // own store, excluding profiles this module manages. Types only, never secrets.
  const gatewayLogins = () => {
    const st = readState("main");
    const set = new Set();
    for (const [id, p] of Object.entries({ ...readShared().profiles, ...((st && st.profiles) || {}) })) {
      if (kManaged.test(id)) continue;
      const fam = familyOf(String(p.provider || "") + "/x");
      if (fam) set.add(fam);
    }
    return [...set];
  };

  return { sync, summary, baseline, plan, availableModels, gatewayLogins, listAgents, readShared, paths: { baselinePath, secretsPath, agentBaselineDir } };
};

// Telegram 786/787: Provider accounts are the single source for anthropic/openai/google.
// These env keys are not synced to auth profiles, not shown in Envars, dropped on save and
// stripped from the gateway env. Telegram 811/813: this build has the accounts feature on
// everywhere; there is no per-instance switch (the branch deployed is the gate).
const kAccountManagedEnv = { ANTHROPIC_API_KEY: "anthropic", OPENAI_API_KEY: "openai", GEMINI_API_KEY: "google" };
// 0.10.2: the feature is on once the startup migration (provider-accounts-migration.js) has
// a store; a failed migration leaves it off so env keys and gateway logins work as in 0.10.1.
let featureOn = false;
const setAccountsFeature = (on) => { featureOn = !!on; };
const accountsFeatureOn = () => featureOn;
const isAccountManagedEnvKey = (key) => featureOn && Object.hasOwn(kAccountManagedEnv, String(key || ""));
const isAccountManagedProvider = (provider) => featureOn && Object.values(kAccountManagedEnv).includes(String(provider || ""));
const stripAccountManagedEnv = (env) => {
  if (!featureOn) return { ...env };
  const next = { ...env };
  for (const k of Object.keys(kAccountManagedEnv)) delete next[k];
  return next;
};

module.exports = { setAccountsFeature, accountsFeatureOn, isAccountManagedEnvKey, isAccountManagedProvider, stripAccountManagedEnv, kAccountManagedEnv, createRuntime, familyOf, kFeatures, kProviderIds, kApprovalMs, kManaged, kBlockedModel, blockId };
