const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { DatabaseSync } = require("node:sqlite");
const { declareInstance, assertInstanceOwner } = require("../../lib/server/provider-accounts-instance");
const { bootstrapProviderAccounts, kMarkerName } = require("../../lib/server/provider-accounts-migration");
const rtMod = require("../../lib/server/preview-runtime");

const CANARY = "FAKE-mig-canary-5d1e";
const env = (extra = {}) => ({ ALPHACLAW_INSTANCE_SERVER: String(process.pid), ...extra });

const seedAgentDb = (file, profiles, state = { version: 1 }) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS auth_profile_store (store_key TEXT PRIMARY KEY NOT NULL, store_json TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT");
  db.exec("CREATE TABLE IF NOT EXISTS auth_profile_state (state_key TEXT PRIMARY KEY NOT NULL, state_json TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT");
  db.prepare("INSERT OR REPLACE INTO auth_profile_store VALUES (?,?,?)").run("primary", JSON.stringify({ version: 1, profiles }), 1);
  db.prepare("INSERT OR REPLACE INTO auth_profile_state VALUES (?,?,?)").run("primary", JSON.stringify(state), 1);
  db.close();
};
const seedStateDb = (file, profiles, state) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE config_machine_state (state_key TEXT PRIMARY KEY, value_json TEXT NOT NULL)");
  db.prepare("INSERT INTO config_machine_state VALUES (?,?)").run("authProfiles.store", JSON.stringify({ version: 1, profiles }));
  db.prepare("INSERT INTO config_machine_state VALUES (?,?)").run("authProfiles.state", JSON.stringify(state));
  db.close();
};
const readAgent = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const s = JSON.parse(db.prepare("SELECT store_json FROM auth_profile_store").get().store_json);
  const t = JSON.parse(db.prepare("SELECT state_json FROM auth_profile_state").get().state_json);
  db.close();
  return { profiles: s.profiles, order: t.order };
};

// Production-shaped fixture (HD, Dec 26 inventory, fake values): env keys, shared store in
// state/openclaw.sqlite with :default API keys, a setup token and two Codex logins of the same
// account, ten agents, Luxo on HD logins only.
const kAgents = ["main", "development", "research", "remy", "colette", "dash-honeycomb", "finance", "italia", "dash-clover", "luxo"];
const build = (root) => {
  const oc = path.join(root, ".openclaw");
  fs.mkdirSync(oc, { recursive: true });
  const entries = Object.fromEntries(kAgents.map((a) => [a, { model: { primary: a === "finance" ? "openai/gpt-6.2-sol" : "anthropic/claude-sonnet-5-5" } }]));
  entries.main.model = { primary: "anthropic/claude-opus-5-5" };
  const envRef = { source: "env", provider: "default", id: "OPENAI_API_KEY" };
  entries.main.memory = { search: { remote: { apiKey: envRef } } };
  fs.writeFileSync(path.join(oc, "openclaw.json"), JSON.stringify({ agents: { defaults: { model: { primary: "openai/gpt-6.2-sol" }, models: {} }, entries }, memory: { search: { remote: { apiKey: envRef } } } }, null, 2));
  const shared = {
    "anthropic:default": { type: "api_key", provider: "anthropic", key: CANARY + "-anth-api" },
    "openai:default": { type: "api_key", provider: "openai", key: CANARY + "-oai-api" },
    "google:default": { type: "api_key", provider: "google", key: CANARY + "-gem-api" },
    "anthropic:manual": { type: "token", provider: "anthropic", token: CANARY + "-setup" },
    // Stale copies (state db, September): same ids, older tokens, another account id.
    "openai:cli-default": { type: "oauth", provider: "openai", access: "a0", refresh: CANARY + "-stale", expires: 1790000000000, accountId: "acct-1" },
    "openai:codex-cli": { type: "oauth", provider: "openai", access: "a0", refresh: CANARY + "-stale", expires: 1790000000000, accountId: "acct-1" },
  };
  const live = {
    "anthropic:manual": { type: "token", provider: "anthropic", token: CANARY + "-setup-main" },
    "openai:cli-default": { type: "oauth", provider: "openai", access: "a1", refresh: CANARY + "-r1", expires: 4102444800000, accountId: "acct-2" },
    "openai:codex-cli": { type: "oauth", provider: "openai", access: "a2", refresh: CANARY + "-r2", expires: 4102444000000, accountId: "acct-3" },
  };
  seedStateDb(path.join(oc, "state", "openclaw.sqlite"), shared, { version: 1, order: { anthropic: ["anthropic:manual", "anthropic:default"] }, lastGood: { anthropic: "anthropic:default", openai: "openai:cli-default" } });
  for (const a of kAgents) seedAgentDb(path.join(oc, "agents", a, "agent", "openclaw-agent.sqlite"), a === "main" ? live : {}, a === "main" ? { version: 1, order: { anthropic: ["anthropic:manual", "anthropic:default"] }, lastGood: { anthropic: "anthropic:manual", openai: "openai:cli-default" } } : { version: 1 });
  fs.writeFileSync(path.join(root, ".env"), `ANTHROPIC_API_KEY=${CANARY}-anth-api\nOPENAI_API_KEY=${CANARY}-oai-api\nGEMINI_API_KEY=${CANARY}-gem-api\n`);
  return oc;
};
const boot = (root, oc, extra = {}) => {
  const logs = [];
  let feature = null;
  const r = bootstrapProviderAccounts({ dataDir: root, openclawDir: oc, env: env(extra.env), envFile: path.join(root, ".env"), createRuntime: extra.createRuntime || rtMod.createRuntime, getCodexAccountId: () => null, setFeature: (on) => { feature = on; }, log: { log: (l) => logs.push(l) } });
  return { r, feature, logs };
};

describe("provider accounts instance guard (incident 2026-12-25)", () => {
  let root, oc;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "pag-")); oc = build(root); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("refuses to write on an instance that never declared the feature (the Dec 25 case)", () => {
    const before = fs.readFileSync(path.join(oc, "openclaw.json"), "utf8");
    const rt = rtMod.createRuntime({ openclawDir: oc, dataDir: root });
    expect(() => rt.sync({ schema: 6, accounts: [], assignments: {}, models: {}, apiApprovals: {}, sharedDefaults: {} })).toThrow(/not configured for provider accounts/);
    expect(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8")).toBe(before);
    expect(readAgent(path.join(oc, "agents", "research", "agent", "openclaw-agent.sqlite")).profiles).toEqual({});
    expect(fs.existsSync(path.join(root, ".hd-preview-runtime-v1.json"))).toBe(false);
  });

  it("has no default paths", () => {
    expect(() => rtMod.createRuntime({})).toThrow(/explicit dataDir and openclawDir/);
    const register = require("../../lib/server/routes/preview-accounts");
    expect(() => register({ all: () => {} }, { featureOn: true })).toThrow(/explicit dataDir and openclawDir/);
  });

  it("only the declared server process may declare or write", () => {
    expect(() => declareInstance({ dataDir: root, openclawDir: oc, env: {} })).toThrow(/only the AlphaClaw server process/);
    declareInstance({ dataDir: root, openclawDir: oc, env: env() });
    expect(() => assertInstanceOwner({ dataDir: root, openclawDir: oc, pid: process.pid + 1 })).toThrow(/not the instance's AlphaClaw server process/);
    expect(() => assertInstanceOwner({ dataDir: root, openclawDir: oc, packageRoot: os.tmpdir() })).toThrow(/not the package the instance runs/);
    expect(assertInstanceOwner({ dataDir: root, openclawDir: oc }).feature).toBe("provider-accounts");
  });

  it("refuses paths that belong to another instance", () => {
    declareInstance({ dataDir: root, openclawDir: oc, env: env() });
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "pag-other-"));
    try {
      fs.writeFileSync(path.join(other, "openclaw.json"), "{}");
      expect(() => assertInstanceOwner({ dataDir: root, openclawDir: other })).toThrow(/OpenClaw dir does not belong/);
      const rt = rtMod.createRuntime({ openclawDir: other, dataDir: root });
      expect(() => rt.sync({ schema: 6, accounts: [], assignments: {}, models: {}, apiApprovals: {}, sharedDefaults: {} })).toThrow(/does not belong/);
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });

  it("a separate process (checkout script) is refused even after the server declared the instance", () => {
    declareInstance({ dataDir: root, openclawDir: oc, env: env() });
    const mod = path.resolve(__dirname, "../../lib/server/preview-runtime.js");
    const script = `const rt=require(${JSON.stringify(mod)}).createRuntime({openclawDir:${JSON.stringify(oc)},dataDir:${JSON.stringify(root)}});try{rt.sync({schema:6,accounts:[],assignments:{},models:{},apiApprovals:{},sharedDefaults:{}});console.log("WROTE")}catch(e){console.log(e.code)}`;
    const out = execFileSync(process.execPath, ["-e", script], { env: { PATH: process.env.PATH, ALPHACLAW_INSTANCE_SERVER: String(process.pid) } }).toString().trim();
    expect(out).toBe("PROVIDER_ACCOUNTS_INSTANCE_GUARD");
  });
});

describe("0.10.2 startup migration (production-shaped fixture)", () => {
  let root, oc;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "pam-")); oc = build(root); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("imports env keys, :default keys, setup token and Codex login; maps agents; keeps models", () => {
    const cfgBefore = JSON.parse(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8"));
    const { r, feature, logs } = boot(root, oc);
    expect(r.status).toBe("migrated");
    expect(feature).toBe(true);
    const st = JSON.parse(fs.readFileSync(path.join(root, ".provider-accounts", "accounts"), "utf8"));
    expect(st.accounts.map((a) => [a.name, Object.keys(a.slots).sort().join("+")]).sort()).toEqual([
      ["Human Decode Anthropic (imported, main)", "api_key+setup_token"],
      ["Human Decode Anthropic (imported, shared)", "api_key+setup_token"],
      ["Human Decode Gemini (imported, shared)", "api_key"],
      ["Human Decode OpenAI (imported, main) 2", "codex_oauth"],
      ["Human Decode OpenAI (imported, main)", "api_key+codex_oauth"],
      ["Human Decode OpenAI (imported, shared)", "api_key+codex_oauth"],
    ]);
    const byName = (n) => st.accounts.find((a) => a.name === n);
    expect(byName("Human Decode Anthropic (imported, main)").slots.setup_token.secret).toBe(CANARY + "-setup-main");
    expect(byName("Human Decode Anthropic (imported, shared)").slots.setup_token.secret).toBe(CANARY + "-setup");
    expect(byName("Human Decode OpenAI (imported, main)").slots.codex_oauth.refresh).toBe(CANARY + "-r1");
    expect(byName("Human Decode OpenAI (imported, main) 2").slots.codex_oauth.refresh).toBe(CANARY + "-r2");
    // Same Codex account twice in the shared store -> one slot.
    expect(byName("Human Decode OpenAI (imported, shared)").slots.codex_oauth.refresh).toBe(CANARY + "-stale");
    // Same credentials as before: main on its own logins, every other agent on the shared ones.
    expect(st.assignments.main.Anthropic).toBe(byName("Human Decode Anthropic (imported, main)").id);
    expect(st.assignments.main.OpenAI).toBe(byName("Human Decode OpenAI (imported, main)").id);
    expect(st.assignments.main.Gemini).toBe(byName("Human Decode Gemini (imported, shared)").id);
    expect(st.assignments.research.Anthropic).toBe(byName("Human Decode Anthropic (imported, shared)").id);
    expect(st.assignments.finance.OpenAI).toBe(byName("Human Decode OpenAI (imported, shared)").id);
    const companies = JSON.parse(fs.readFileSync(path.join(root, ".hd-preview-companies-v1.json"), "utf8")).agents;
    for (const a of kAgents) expect(companies[a]).toBe(a === "luxo" ? "Full Beaker" : "Human Decode");
    expect(Object.keys(st.assignments).sort()).toEqual(kAgents.filter((a) => a !== "luxo").sort());
    expect(Object.keys(st.sharedDefaults).sort()).toEqual(["Anthropic", "Gemini", "OpenAI"]);
    // Models preserved for every mapped agent; Luxo (Full Beaker, no FB login) is blocked.
    const cfg = JSON.parse(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8"));
    for (const a of kAgents.filter((x) => x !== "luxo")) expect(cfg.agents.entries[a].model).toEqual(cfgBefore.agents.entries[a].model);
    expect(cfg.agents.entries.luxo.model).toEqual(cfgBefore.agents.entries.luxo.model);
    const luxo = readAgent(path.join(oc, "agents", "luxo", "agent", "openclaw-agent.sqlite"));
    expect(luxo.order).toEqual({ openai: [rtMod.blockId("openai")], anthropic: [rtMod.blockId("anthropic")], google: [rtMod.blockId("google")] });
    // Each HD agent: subscription only for Anthropic/OpenAI, API key for Gemini.
    const w = readAgent(path.join(oc, "agents", "research", "agent", "openclaw-agent.sqlite"));
    expect(w.order.anthropic).toHaveLength(1);
    expect(w.order.anthropic[0]).toMatch(/^anthropic:hdp-[0-9a-f]{8}-sub$/);
    expect(w.order.openai[0]).toMatch(/^openai:hdp-[0-9a-f]{8}-sub$/);
    expect(w.order.google[0]).toMatch(/^google:hdp-[0-9a-f]{8}-api$/);
    expect(w.profiles[w.order.anthropic[0]].token).toBe(CANARY + "-setup");
    // Shared features on the imported keys through the file ref; no secrets in logs.
    expect(cfg.memory.search.remote.apiKey.provider).toBe("hdpreview");
    // Main's agent-level override pointed at env OPENAI_API_KEY; now at the shared ref.
    expect(cfg.agents.entries.main.memory.search.remote.apiKey.provider).toBe("hdpreview");
    expect(JSON.stringify(cfg)).not.toMatch(/"source":"env","provider":"default","id":"(OPENAI|ANTHROPIC|GEMINI)_API_KEY"/);
    expect(cfg.tts.provider).toBe("openai");
    expect(cfg.plugins.entries.google.config.webSearch.apiKey.provider).toBe("hdpreview");
    expect(logs.join("\n")).not.toContain(CANARY);
    const marker = JSON.parse(fs.readFileSync(path.join(root, kMarkerName), "utf8"));
    expect(marker.status).toBe("migrated");
    expect(JSON.stringify(marker)).not.toContain(CANARY);
    // Backup is private.
    const bdir = path.join(root, ".provider-accounts-migration-backup-v1");
    expect(fs.statSync(bdir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.join(bdir, "auth-backup.json")).mode & 0o777).toBe(0o600);
    // Env keys are stripped from the gateway env once the feature is on.
    rtMod.setAccountsFeature(true);
    expect(rtMod.stripAccountManagedEnv({ ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "y", GEMINI_API_KEY: "z", OTHER: "k" })).toEqual({ OTHER: "k" });
    rtMod.setAccountsFeature(false);
    expect(rtMod.stripAccountManagedEnv({ ANTHROPIC_API_KEY: "x" })).toEqual({ ANTHROPIC_API_KEY: "x" });
  });

  it("is idempotent: a second boot never re-imports or rewrites the store", () => {
    boot(root, oc);
    const f = path.join(root, ".provider-accounts", "accounts");
    const a = fs.readFileSync(f, "utf8");
    const m1 = fs.statSync(f).mtimeMs;
    const { r, feature } = boot(root, oc);
    expect(r.status).toMatch(/store present/);
    expect(feature).toBe(true);
    expect(fs.readFileSync(f, "utf8")).toBe(a);
    expect(fs.statSync(f).mtimeMs).toBe(m1);
  });

  it("aborts, restores and stays in legacy mode when applying fails", () => {
    const cfgBefore = fs.readFileSync(path.join(oc, "openclaw.json"), "utf8");
    const dbBefore = readAgent(path.join(oc, "agents", "research", "agent", "openclaw-agent.sqlite"));
    const failing = (o) => { const rt = rtMod.createRuntime(o); return { ...rt, sync: (s) => { rt.sync(s); throw Error("simulated failure after writes"); } }; };
    const { r, feature } = boot(root, oc, { createRuntime: failing });
    expect(feature).toBe(false);
    expect(r.status).toMatch(/migration failed; restored/);
    expect(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8")).toBe(cfgBefore);
    expect(readAgent(path.join(oc, "agents", "research", "agent", "openclaw-agent.sqlite"))).toEqual(dbBefore);
    expect(fs.existsSync(path.join(root, ".provider-accounts", "accounts"))).toBe(false);
    expect(fs.existsSync(path.join(root, ".hd-preview-companies-v1.json"))).toBe(false);
    // Stays off on the next boot; no retry loop.
    expect(boot(root, oc).feature).toBe(false);
  });

  it("does nothing when the process is not the declared server", () => {
    const before = fs.readFileSync(path.join(oc, "openclaw.json"), "utf8");
    let feature = null;
    const r = bootstrapProviderAccounts({ dataDir: root, openclawDir: oc, env: {}, createRuntime: rtMod.createRuntime, getCodexAccountId: () => null, setFeature: (on) => { feature = on; }, log: { log: () => {} } });
    expect(feature).toBe(false);
    expect(r.featureOn).toBe(false);
    expect(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8")).toBe(before);
    expect(fs.existsSync(path.join(root, ".provider-accounts"))).toBe(false);
  });

  it("restore.cjs puts the pre-migration auth state back and carries a refreshed Codex token", () => {
    const cfgBefore = fs.readFileSync(path.join(oc, "openclaw.json"), "utf8");
    const mainBefore = readAgent(path.join(oc, "agents", "main", "agent", "openclaw-agent.sqlite"));
    boot(root, oc);
    // Simulate a token refresh on main's managed Codex profile after migration.
    const mainDb = path.join(oc, "agents", "main", "agent", "openclaw-agent.sqlite");
    const m = readAgent(mainDb);
    const managed = m.order.openai[0];
    const db = new DatabaseSync(mainDb);
    const s = JSON.parse(db.prepare("SELECT store_json FROM auth_profile_store").get().store_json);
    s.profiles[managed] = { ...s.profiles[managed], refresh: CANARY + "-rotated", expires: 4102444900000 };
    db.prepare("UPDATE auth_profile_store SET store_json=?").run(JSON.stringify(s));
    db.close();
    execFileSync(process.execPath, [path.join(root, ".provider-accounts-migration-backup-v1", "restore.cjs")], { env: { PATH: process.env.PATH } });
    expect(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8")).toBe(cfgBefore);
    const after = readAgent(mainDb);
    expect(after.order).toEqual(mainBefore.order);
    expect(Object.keys(after.profiles).sort()).toEqual(Object.keys(mainBefore.profiles).sort());
    expect(after.profiles["openai:cli-default"].refresh).toBe(CANARY + "-rotated");
    expect(readAgent(path.join(oc, "agents", "research", "agent", "openclaw-agent.sqlite")).profiles).toEqual({});
    expect(fs.existsSync(path.join(root, ".provider-accounts", "accounts"))).toBe(false);
  });
});
