// DecodeClaw 0.10.2: one-time, production-safe import of existing credentials into Provider
// accounts (Kevin Telegram 830/836).
//
// Runs once inside the AlphaClaw server process at startup, before routes and the gateway:
// - Store present           -> nothing to do, feature on.
// - Marker "failed"         -> feature off (0.10.1 behaviour) until an operator removes it.
// - Marker "migrated"       -> store was removed on purpose; feature on with a fresh store.
// - Otherwise               -> import, back up, write the store, apply it. Any failure
//                              restores the backup and leaves the feature off.
// Imports (names and types are logged, never values):
//   env ANTHROPIC/OPENAI/GEMINI keys and '<provider>:default' API profiles -> api_key slots
//   anthropic token profiles (setup token) -> setup_token; openai oauth (Codex) -> codex_oauth
//   from the gateway's shared store (state/openclaw.sqlite or main's agent db) and main's db.
//   A non-main agent's own logins are imported into an account of that agent's company.
// Company: instance company (DECODE_INSTANCE_COMPANY, default Human Decode) for every agent,
// except an existing mapping (company file) or a built-in one (Luxo -> Full Beaker).
// Agents keep their configured models; nothing in openclaw.json is chosen for them.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { declareInstance, assertInstanceOwner } = require("./provider-accounts-instance");

const kMarkerName = ".provider-accounts-migration-v1.json";
const kBackupName = ".provider-accounts-migration-backup-v1";
const kEnv = { Anthropic: "ANTHROPIC_API_KEY", OpenAI: "OPENAI_API_KEY", Gemini: "GEMINI_API_KEY" };
const kPid = { Anthropic: "anthropic", OpenAI: "openai", Gemini: "google" };
const kManagedId = /:hdp-[0-9a-f]{8}-(sub|api|none)$/;
const kBuiltInCompanies = { main: "Human Decode", luxo: "Full Beaker" };

const providerOf = (pid) => Object.keys(kPid).find((k) => kPid[k] === pid) || null;
const hash = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");

const readEnvFile = (file) => {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      out[m[1]] = v;
    }
  } catch {}
  return out;
};

const readAgentAuth = (file) => {
  if (!fs.existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const s = db.prepare("SELECT store_json FROM auth_profile_store WHERE store_key = ?").get("primary");
    const t = db.prepare("SELECT state_json FROM auth_profile_state WHERE state_key = ?").get("primary");
    return { storeJson: s ? s.store_json : null, stateJson: t ? t.state_json : null };
  } finally {
    db.close();
  }
};
const readStateDbAuth = (file) => {
  if (!fs.existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='config_machine_state'").get();
    if (!has) return null;
    const s = db.prepare("SELECT value_json FROM config_machine_state WHERE state_key = ?").get("authProfiles.store");
    const t = db.prepare("SELECT value_json FROM config_machine_state WHERE state_key = ?").get("authProfiles.state");
    if (!s && !t) return null;
    return { storeJson: s ? s.value_json : null, stateJson: t ? t.value_json : null };
  } finally {
    db.close();
  }
};
const parse = (j, d) => { try { return j ? JSON.parse(j) : d; } catch { return d; } };

// Classify one stored profile into an account slot, or null when it is not importable.
const slotOf = (id, p, getCodexAccountId) => {
  if (!p || kManagedId.test(id)) return null;
  const provider = providerOf(p.provider);
  if (!provider) return null;
  if (p.type === "api_key" && typeof p.key === "string" && p.key.trim()) return { provider, slot: "api_key", value: { secret: p.key }, fp: hash(p.key) };
  if (provider === "Anthropic" && p.type === "token" && typeof p.token === "string" && p.token.trim()) {
    if (typeof p.expires === "number" && p.expires < Date.now()) return null;
    return { provider, slot: "setup_token", value: { secret: p.token }, fp: hash(p.token) };
  }
  if (provider === "OpenAI" && p.type === "oauth" && p.access && p.refresh) {
    let accountId = p.accountId || null;
    try { accountId = accountId || getCodexAccountId(String(p.access)) || null; } catch {}
    return { provider, slot: "codex_oauth", value: { access: String(p.access), refresh: String(p.refresh), expires: Number(p.expires) || 0, ...(accountId ? { accountId } : {}) }, fp: accountId ? "acct:" + hash(accountId) : hash(p.refresh) };
  }
  return null;
};

// Pure planning step: inputs -> { accounts, assignments, companies, sharedDefaults, imported }.
// "Same credentials as before" (Kevin, Telegram 830): non-main agents inherited the gateway's
// shared store; main used its own store first. These can differ (HD production, Dec 26: two
// different setup tokens and three Codex accounts), so they become separate accounts:
//   shared set -> every non-main agent of the instance company (and main where main has no own)
//   main set   -> main, for each provider where main's own store holds a different login.
const planMigration = ({ roster, instanceCompany, companyMap, env, shared, mainOwn, agentOwn, getCodexAccountId, now = Date.now() }) => {
  const companyFor = (a) => (Object.hasOwn(companyMap, a) ? companyMap[a] : Object.hasOwn(kBuiltInCompanies, a) ? kBuiltInCompanies[a] : instanceCompany);
  const companies = Object.fromEntries(roster.map((a) => [a, companyFor(a)]));
  const accounts = [];
  const imported = [];
  const newAccount = (name, company, provider) => {
    const a = { id: crypto.randomUUID(), name, company, provider, slots: {} };
    accounts.push(a);
    return a;
  };
  const subSlotOf = { Anthropic: "setup_token", OpenAI: "codex_oauth", Gemini: null };
  // Ordered, de-duplicated subscription and API candidates of one store for one provider.
  const candidates = (profiles, state, provider, withEnv) => {
    const pid = kPid[provider];
    const order = (state && state.order && state.order[pid]) || [];
    const lastGood = state && state.lastGood && state.lastGood[pid];
    const rank = (id) => (lastGood === id ? -1 : 0) + (order.indexOf(id) >= 0 ? order.indexOf(id) : 100) + (id === pid + ":default" ? -0.1 : 0);
    const subs = [];
    const apis = [];
    const seen = new Map();
    if (withEnv) {
      const v = env[kEnv[provider]];
      if (typeof v === "string" && v.trim()) { apis.push({ from: "env:" + kEnv[provider], value: { secret: v.trim() }, fp: hash(v.trim()) }); seen.set(hash(v.trim()), apis[0]); }
    }
    for (const id of Object.keys(profiles || {}).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
      const c = slotOf(id, profiles[id], getCodexAccountId);
      if (!c || c.provider !== provider) continue;
      const dup = seen.get(c.fp);
      if (dup) {
        // Same Codex account twice: keep the ranked one unless it is older.
        if (c.slot === "codex_oauth" && c.value.expires > dup.value.expires && dup.from !== lastGood) Object.assign(dup, { from: id, value: c.value });
        continue;
      }
      const rec = { from: id, value: c.value, fp: c.fp };
      seen.set(c.fp, rec);
      (c.slot === "api_key" ? apis : subs).push(rec);
    }
    return { subs, apis };
  };
  // Account i pairs the i-th subscription with the i-th API key.
  const materialize = (set, provider, label, company) => {
    const out = [];
    for (let i = 0; i < Math.max(set.subs.length, set.apis.length); i++) {
      const sub = set.subs[i], api = set.apis[i];
      const acct = newAccount(company + " " + provider + " " + label + (i ? " " + (i + 1) : ""), company, provider);
      if (sub && subSlotOf[provider]) { acct.slots[subSlotOf[provider]] = { ...sub.value, setAt: now }; imported.push({ account: acct.id, provider, slot: subSlotOf[provider], from: label + "/" + sub.from }); }
      if (api) { acct.slots.api_key = { ...api.value, setAt: now }; imported.push({ account: acct.id, provider, slot: "api_key", from: label + "/" + api.from }); }
      out.push(acct);
    }
    return out;
  };
  const sharedProfiles = (shared && shared.profiles) || {};
  const sharedState = (shared && shared.state) || {};
  const mainProfiles = (mainOwn && mainOwn.profiles) || {};
  const mainState = (mainOwn && mainOwn.state) || {};
  const sharedFor = {};
  const mainFor = {};
  for (const provider of Object.keys(kPid)) {
    const sh = candidates(sharedProfiles, sharedState, provider, true);
    const shAccts = materialize(sh, provider, "(imported, shared)", instanceCompany);
    if (shAccts.length) sharedFor[provider] = shAccts[0];
    // Main's own logins that the shared set does not already hold.
    const shFps = new Set([...sh.subs, ...sh.apis].map((x) => x.fp));
    const own = candidates(mainProfiles, mainState, provider, false);
    const ownSubs = own.subs.filter((x) => !shFps.has(x.fp));
    const ownApis = own.apis.filter((x) => !shFps.has(x.fp));
    if (ownSubs.length || ownApis.length) {
      // Main's API key, when it has none of its own, is the same key it read before.
      const mainSet = { subs: ownSubs, apis: ownApis.length ? ownApis : sh.apis.slice(0, 1) };
      const mAccts = materialize(mainSet, provider, "(imported, main)", instanceCompany);
      mainFor[provider] = mAccts[0];
    }
  }
  const assignments = {};
  for (const a of roster) {
    if (companies[a] !== instanceCompany) continue;
    const pick = (p) => (a === "main" && mainFor[p] ? mainFor[p] : sharedFor[p]) || null;
    assignments[a] = Object.fromEntries(Object.keys(kPid).map((p) => [p, pick(p) ? pick(p).id : null]));
  }
  // A non-main agent's own logins belong to that agent and its company only.
  for (const [agent, own] of Object.entries(agentOwn || {})) {
    if (agent === "main" || !companies[agent]) continue;
    for (const provider of Object.keys(kPid)) {
      let acct = null;
      for (const [id, p] of Object.entries((own && own.profiles) || {})) {
        if (id === kPid[provider] + ":default" && p.type === "api_key") continue; // env-derived copy
        const c = slotOf(id, p, getCodexAccountId);
        if (!c || c.provider !== provider) continue;
        acct = acct || newAccount(agent + " " + provider + " (imported)", companies[agent], provider);
        if (acct.slots[c.slot]) continue;
        acct.slots[c.slot] = { ...c.value, setAt: now };
        imported.push({ account: acct.id, provider, slot: c.slot, from: agent + "/" + id });
      }
      if (acct) {
        assignments[agent] = assignments[agent] || Object.fromEntries(Object.keys(kPid).map((p) => [p, null]));
        assignments[agent][provider] = acct.id;
      }
    }
  }
  const sharedDefaults = {};
  for (const p of Object.keys(kPid)) if (sharedFor[p] && sharedFor[p].slots.api_key) sharedDefaults[p] = sharedFor[p].id;
  return { accounts, assignments, companies, sharedDefaults, imported };
};

// Standalone rollback script written next to the backup. It needs only node:sqlite, so it
// runs on 0.10.1 after a rollback deploy, with the gateway stopped, without AlphaClaw.
const kRestoreScript = `// Restore pre-0.10.2 auth state. Run with the gateway stopped:
//   node ${"<backupDir>"}/restore.cjs
const fs = require("node:fs"), path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const dir = __dirname;
const b = JSON.parse(fs.readFileSync(path.join(dir, "auth-backup.json"), "utf8"));
const writeAgent = (file, rec) => {
  if (!fs.existsSync(file)) return "missing";
  const db = new DatabaseSync(file);
  try {
    db.exec("BEGIN IMMEDIATE");
    const ts = Date.now();
    if (rec.storeJson === null) db.prepare("DELETE FROM auth_profile_store WHERE store_key='primary'").run();
    else db.prepare("INSERT INTO auth_profile_store (store_key, store_json, updated_at) VALUES ('primary', ?, ?) ON CONFLICT(store_key) DO UPDATE SET store_json=excluded.store_json, updated_at=excluded.updated_at").run(rec.storeJson, ts);
    if (rec.stateJson === null) db.prepare("DELETE FROM auth_profile_state WHERE state_key='primary'").run();
    else db.prepare("INSERT INTO auth_profile_state (state_key, state_json, updated_at) VALUES ('primary', ?, ?) ON CONFLICT(state_key) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at").run(rec.stateJson, ts);
    db.exec("COMMIT");
    return "restored";
  } catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; } finally { db.close(); }
};
// Codex refresh tokens rotate: carry the freshest token of each imported Codex login back
// into its original profile so the restored login still refreshes.
const fresh = {};
for (const a of Object.keys(b.agents)) {
  const f = path.join(b.openclawDir, "agents", a, "agent", "openclaw-agent.sqlite");
  if (!fs.existsSync(f)) continue;
  const db = new DatabaseSync(f, { readOnly: true });
  try {
    const s = db.prepare("SELECT store_json FROM auth_profile_store WHERE store_key='primary'").get();
    const profiles = s ? JSON.parse(s.store_json).profiles || {} : {};
    for (const [id, p] of Object.entries(profiles)) if (p.type === "oauth" && b.codexProfileMap[id] && (!fresh[id] || p.expires > fresh[id].expires)) fresh[id] = p;
  } finally { db.close(); }
}
const carry = (storeJson) => {
  if (!storeJson) return storeJson;
  const st = JSON.parse(storeJson);
  for (const [managed, original] of Object.entries(b.codexProfileMap)) {
    const f = fresh[managed], o = st.profiles && st.profiles[original];
    if (f && o && o.type === "oauth" && f.expires > (o.expires || 0)) Object.assign(o, { access: f.access, refresh: f.refresh, expires: f.expires });
  }
  return JSON.stringify(st);
};
const out = {};
for (const [a, rec] of Object.entries(b.agents)) {
  const r = a === "main" ? { ...rec, storeJson: carry(rec.storeJson) } : rec;
  out[a] = writeAgent(path.join(b.openclawDir, "agents", a, "agent", "openclaw-agent.sqlite"), r);
}
fs.writeFileSync(path.join(b.openclawDir, "openclaw.json"), b.openclawJson);
const store = path.join(b.dataDir, ".provider-accounts");
if (fs.existsSync(store)) fs.renameSync(store, path.join(dir, "provider-accounts.rolled-back-" + Date.now()));
fs.writeFileSync(path.join(b.dataDir, ".provider-accounts-migration-v1.json"), JSON.stringify({ schema: 1, status: "rolled-back", at: Date.now() }), { mode: 0o600 });
console.log(JSON.stringify({ restored: out, openclawJson: "restored", codexCarried: Object.keys(fresh).length }));
`;

const writePrivate = (file, text) => {
  const tmp = file + "." + crypto.randomUUID();
  try {
    fs.writeFileSync(tmp, text, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
};

// Entry point. Returns { featureOn, status, counts }. Never throws.
const bootstrapProviderAccounts = ({ dataDir, openclawDir, env = process.env, envFile, createRuntime, getCodexAccountId, setFeature, log = console }) => {
  const result = (featureOn, status, extra = {}) => {
    setFeature(featureOn);
    log.log(`[provider-accounts] ${status}${extra.counts ? " " + JSON.stringify(extra.counts) : ""}${extra.error ? ": " + extra.error : ""}`);
    return { featureOn, status, ...extra };
  };
  try {
    declareInstance({ dataDir, openclawDir, env });
  } catch (e) {
    return result(false, "instance not declared; accounts feature off", { error: String(e.message).slice(0, 200) });
  }
  const storeDir = path.join(dataDir, ".provider-accounts");
  const markerFile = path.join(dataDir, kMarkerName);
  if (fs.existsSync(path.join(storeDir, "accounts"))) return result(true, "store present; no migration");
  const marker = parse(fs.existsSync(markerFile) ? fs.readFileSync(markerFile, "utf8") : null, null);
  if (marker && marker.status === "failed") return result(false, "previous migration failed; legacy credentials in use (remove " + kMarkerName + " to retry)");
  if (marker && marker.status === "migrated") return result(true, "store removed after migration; starting empty");

  const backupDir = path.join(dataDir, kBackupName);
  let backupWritten = false;
  let storeWritten = false;
  const companiesFile = path.join(dataDir, ".hd-preview-companies-v1.json");
  const companiesBefore = fs.existsSync(companiesFile) ? fs.readFileSync(companiesFile, "utf8") : null;
  try {
    assertInstanceOwner({ dataDir, openclawDir });
    const cfgText = fs.readFileSync(path.join(openclawDir, "openclaw.json"), "utf8");
    const cfg = JSON.parse(cfgText);
    const roster = ["main", ...Object.keys(cfg.agents?.entries || {}).filter((a) => a !== "main" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(a))];
    const agentDb = (a) => path.join(openclawDir, "agents", a, "agent", "openclaw-agent.sqlite");
    const raw = {};
    for (const a of roster) raw[a] = readAgentAuth(agentDb(a));
    const stateRaw = readStateDbAuth(path.join(openclawDir, "state", "openclaw.sqlite"));
    const shared = stateRaw
      ? { layout: "state-db", profiles: parse(stateRaw.storeJson, {}).profiles || {}, state: parse(stateRaw.stateJson, {}) }
      : { layout: "main-agent", profiles: parse(raw.main && raw.main.storeJson, {}).profiles || {}, state: parse(raw.main && raw.main.stateJson, {}) };
    const fileEnv = envFile ? readEnvFile(envFile) : {};
    const mergedEnv = {};
    for (const k of Object.values(kEnv)) mergedEnv[k] = (env[k] && String(env[k]).trim()) || fileEnv[k] || "";
    const companyMap = parse(companiesBefore, null)?.agents || {};
    const instanceCompany = String(env.DECODE_INSTANCE_COMPANY || "Human Decode");
    const mainOwn = { profiles: parse(raw.main && raw.main.storeJson, {}).profiles || {}, state: parse(raw.main && raw.main.stateJson, {}) };
    const agentOwn = Object.fromEntries(roster.filter((a) => a !== "main").map((a) => [a, { profiles: parse(raw[a] && raw[a].storeJson, {}).profiles || {} }]));
    const p = planMigration({ roster, instanceCompany, companyMap, env: mergedEnv, shared, mainOwn, agentOwn, getCodexAccountId });

    // Backup of the pre-migration auth state, then the rollback script.
    fs.mkdirSync(backupDir, { mode: 0o700, recursive: true });
    const st = fs.lstatSync(backupDir);
    if (!st.isDirectory() || st.mode & 0o077) throw Error("unsafe backup dir");
    const codexProfileMap = {};
    for (const i of p.imported) if (i.slot === "codex_oauth" && i.from.startsWith("(imported, main)/")) codexProfileMap["openai:hdp-" + i.account.replace(/-/g, "").slice(0, 8) + "-sub"] = i.from.slice("(imported, main)/".length);
    writePrivate(path.join(backupDir, "auth-backup.json"), JSON.stringify({ schema: 1, createdAt: Date.now(), dataDir, openclawDir, openclawJson: cfgText, companiesFile: companiesBefore, agents: Object.fromEntries(roster.filter((a) => raw[a]).map((a) => [a, raw[a]])), stateDb: stateRaw, envKeysPresent: Object.keys(mergedEnv).filter((k) => mergedEnv[k]), codexProfileMap }));
    writePrivate(path.join(backupDir, "restore.cjs"), kRestoreScript);
    backupWritten = true;

    // Company map, then the store (wx: never overwrites an existing store).
    writePrivate(companiesFile, JSON.stringify({ schema: 1, agents: p.companies }));
    fs.mkdirSync(storeDir, { mode: 0o700, recursive: true });
    const state = { schema: 6, accounts: p.accounts, assignments: p.assignments, models: {}, apiApprovals: {}, sharedDefaults: p.sharedDefaults };
    fs.writeFileSync(path.join(storeDir, "accounts"), JSON.stringify(state), { flag: "wx", mode: 0o600 });
    storeWritten = true;

    // Apply once now; a failure here rolls everything back.
    const rt = createRuntime({ openclawDir, dataDir, companyOf: (a) => (a === "main" ? "Human Decode" : p.companies[a] || null) });
    rt.sync(state);
    const counts = {
      layout: shared.layout,
      accounts: p.accounts.length,
      slots: p.imported.reduce((m, i) => ((m[i.provider + "." + i.slot] = (m[i.provider + "." + i.slot] || 0) + 1), m), {}),
      agents: roster.length,
      mapped: Object.fromEntries(Object.entries(p.companies).map(([a, c]) => [a, c])),
      sharedDefaults: Object.keys(p.sharedDefaults),
    };
    writePrivate(markerFile, JSON.stringify({ schema: 1, status: "migrated", at: Date.now(), counts, sources: p.imported.map((i) => ({ provider: i.provider, slot: i.slot, from: i.from })) }));
    return result(true, "migrated", { counts });
  } catch (e) {
    const error = String((e && e.message) || e).slice(0, 200);
    try {
      if (backupWritten) {
        const b = JSON.parse(fs.readFileSync(path.join(backupDir, "auth-backup.json"), "utf8"));
        fs.writeFileSync(path.join(openclawDir, "openclaw.json"), b.openclawJson);
        for (const [a, rec] of Object.entries(b.agents)) {
          const db = new DatabaseSync(path.join(openclawDir, "agents", a, "agent", "openclaw-agent.sqlite"));
          try {
            db.exec("BEGIN IMMEDIATE");
            const ts = Date.now();
            if (rec.storeJson !== null) db.prepare("INSERT INTO auth_profile_store (store_key, store_json, updated_at) VALUES ('primary', ?, ?) ON CONFLICT(store_key) DO UPDATE SET store_json=excluded.store_json, updated_at=excluded.updated_at").run(rec.storeJson, ts);
            if (rec.stateJson !== null) db.prepare("INSERT INTO auth_profile_state (state_key, state_json, updated_at) VALUES ('primary', ?, ?) ON CONFLICT(state_key) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at").run(rec.stateJson, ts);
            db.exec("COMMIT");
          } catch (err) { try { db.exec("ROLLBACK"); } catch {} throw err; } finally { db.close(); }
        }
        if (companiesBefore === null) fs.rmSync(companiesFile, { force: true }); else writePrivate(companiesFile, companiesBefore);
      }
      if (storeWritten) fs.renameSync(storeDir, path.join(backupDir, "provider-accounts.failed-" + Date.now()));
      writePrivate(markerFile, JSON.stringify({ schema: 1, status: "failed", at: Date.now(), error }));
    } catch (e2) {
      return result(false, "migration failed and restore failed; legacy mode", { error: error + " / " + String(e2.message).slice(0, 120) });
    }
    return result(false, "migration failed; restored; legacy credentials in use", { error });
  }
};

module.exports = { bootstrapProviderAccounts, planMigration, kMarkerName, kBackupName };
