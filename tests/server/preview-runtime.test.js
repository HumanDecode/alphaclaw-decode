const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const request = require("supertest");
const { DatabaseSync } = require("node:sqlite");
const register = require("../../lib/server/routes/preview-accounts");
const rtMod = require("../../lib/server/preview-runtime");

const kOrigin = "https://staging.test";
const FAKE = "FAKE-rt-canary-91c2";
const kStaging = { RAILWAY_SERVICE_ID: "b07ee013-f0ce-4327-9338-a5238c6fa003", RAILWAY_ENVIRONMENT_ID: "8fdba460-45c5-46f4-a103-57bcd981289a" };

const seedDb = (file, profiles, state = { version: 1 }) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS auth_profile_store (store_key TEXT PRIMARY KEY NOT NULL, store_json TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT");
  db.exec("CREATE TABLE IF NOT EXISTS auth_profile_state (state_key TEXT PRIMARY KEY NOT NULL, state_json TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT");
  db.prepare("INSERT OR REPLACE INTO auth_profile_store VALUES (?,?,?)").run("primary", JSON.stringify({ version: 1, profiles }), 1);
  db.prepare("INSERT OR REPLACE INTO auth_profile_state VALUES (?,?,?)").run("primary", JSON.stringify(state), 1);
  db.close();
};
const readDb = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const s = JSON.parse(db.prepare("SELECT store_json FROM auth_profile_store").get().store_json);
  const t = JSON.parse(db.prepare("SELECT state_json FROM auth_profile_state").get().state_json);
  const u = db.prepare("SELECT updated_at FROM auth_profile_store").get().updated_at;
  db.close();
  return { profiles: s.profiles, order: t.order, updatedAt: u };
};

describe("preview runtime wiring (stop-and-ask, company isolation)", () => {
  let root, oc, data, shm, bodies;
  const fixture = { "openai:preview-0": { type: "oauth", provider: "openai", access: "not-a-token", refresh: "not-a-token", expires: 4102444800000 } };
  const db = (a) => path.join(oc, "agents", a, "agent", "openclaw-agent.sqlite");
  const cfg = () => JSON.parse(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8"));
  const mk = () => {
    const app = express();
    app.use(express.json());
    const reg = register(app, { force: true, root: shm, requireTmpfs: false, origin: kOrigin, env: {}, noTimer: true, openclawDir: oc, dataDir: data });
    return { app, reg };
  };
  const post = async (app, body) => {
    const r = await request(app).post("/api/models/preview-accounts").set("Origin", kOrigin).send(body);
    bodies.push(JSON.stringify(r.body));
    return r;
  };
  const account = async (app, name, company, provider, slots) => {
    const id = (await post(app, { action: "create", name, company, provider })).body.created;
    for (const slot of slots) expect((await post(app, { action: "setSlot", id, slot, secret: FAKE + "-" + name + "-" + slot })).status).toBe(200);
    return id;
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "prt-"));
    oc = path.join(root, ".openclaw");
    data = root;
    shm = path.join(root, "shm");
    fs.mkdirSync(shm);
    fs.mkdirSync(oc, { recursive: true });
    bodies = [];
    fs.writeFileSync(path.join(oc, "openclaw.json"), JSON.stringify({
      agents: {
        defaults: { model: { primary: "openai/gpt-x" }, models: { "openai/gpt-x": {}, "anthropic/claude-x": { alias: "Claude X" }, "anthropic/claude-y": {}, "google/gemini-x": {}, "mistral/m-x": {} } },
        entries: { main: { name: "Edna", model: { primary: "openai/gpt-x" } }, luxo: { name: "Luxo" }, research: { name: "Wall-E" } },
      },
    }));
    seedDb(db("main"), { ...fixture, "anthropic:default": { type: "api_key", provider: "anthropic", key: FAKE + "-env" } });
    seedDb(db("luxo"), { ...fixture });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("materializes subscription-first models and accounts, isolates companies, clears, survives restart", async () => {
    let { app } = mk();
    const hdc = await account(app, "HD Claude", "Human Decode", "Anthropic", ["setup_token", "api_key"]);
    const hdg = await account(app, "HD Gemini", "Human Decode", "Gemini", ["api_key"]);
    const fbc = await account(app, "FB Claude", "Full Beaker", "Anthropic", ["setup_token", "api_key"]);
    // Baseline captured once with no secrets.
    const baselineFile = path.join(data, ".hd-preview-runtime-v1.json");
    expect(fs.existsSync(baselineFile)).toBe(true);
    expect(fs.readFileSync(baselineFile, "utf8")).not.toContain(FAKE);

    // Model validation: secondary must be a different provider; unknown or no-login models rejected.
    const asg = (agent, extra) => post(app, { action: "assign", agent, ...extra });
    expect((await asg("main", { accounts: { Anthropic: hdc }, models: { primary: "anthropic/claude-x", secondary: "anthropic/claude-y" } })).status).toBe(400);
    expect((await asg("main", { accounts: { Anthropic: hdc }, models: { primary: "anthropic/nope" } })).status).toBe(400);
    expect((await asg("main", { accounts: { Anthropic: hdc }, models: { primary: "mistral/m-x" } })).status).toBe(400);
    expect((await asg("main", { accounts: { Anthropic: hdc }, models: { secondary: "google/gemini-x" } })).status).toBe(400);
    expect((await asg("main", { accounts: { Anthropic: hdc }, credential: "api_key" })).status).toBe(400);
    expect((await asg("luxo", { accounts: { Anthropic: hdc } })).status).toBe(400);
    // Gemini has no subscription, so an approval for it is rejected.
    expect((await asg("main", { accounts: { Gemini: hdg }, apiApproval: { Gemini: true } })).status).toBe(400);

    const ok = await asg("main", { accounts: { Anthropic: hdc, Gemini: hdg }, models: { primary: "anthropic/claude-x", secondary: "google/gemini-x" } });
    expect(ok.status).toBe(200);
    let m = readDb(db("main"));
    const sub = Object.keys(m.profiles).find((k) => /^anthropic:hdp-.*-sub$/.test(k));
    const gapi = Object.keys(m.profiles).find((k) => /^google:hdp-.*-api$/.test(k));
    expect(m.profiles[sub]).toMatchObject({ type: "token", provider: "anthropic" });
    expect(Object.keys(m.profiles).some((k) => /^anthropic:hdp-.*-api$/.test(k))).toBe(false); // stop-and-ask: no API key
    expect(m.profiles["anthropic:default"]).toBeUndefined(); // env-derived default removed
    expect(m.profiles["openai:preview-0"]).toBeDefined(); // unrelated profile kept
    expect(m.order).toEqual({ anthropic: [sub], google: [gapi] });
    expect(cfg().agents.entries.main.model).toEqual({ primary: "anthropic/claude-x", fallbacks: ["google/gemini-x"] });
    // Luxo has no account yet: every provider main holds (managed or gateway login) is
    // blocked for it with an explicit empty order.
    let l = readDb(db("luxo"));
    expect(l.order).toEqual({ openai: [], anthropic: [], google: [] });
    expect(Object.keys(l.profiles).some((k) => k.includes(":hdp-"))).toBe(false);
    expect(cfg().agents.entries.luxo.model).toBeUndefined();

    const lx = await asg("luxo", { accounts: { Anthropic: fbc }, models: { primary: "anthropic/claude-y" } });
    expect(lx.status).toBe(200);
    l = readDb(db("luxo"));
    const fsub = Object.keys(l.profiles).find((k) => /^anthropic:hdp-.*-sub$/.test(k));
    expect(Object.keys(l.profiles).filter((k) => k.includes(":hdp-"))).toEqual([fsub]);
    expect(l.order).toEqual({ openai: [], anthropic: [fsub], google: [] });
    expect(cfg().agents.entries.luxo.model).toEqual({ primary: "anthropic/claude-y", fallbacks: [] });
    // Runtime summary exposes ids/types only.
    const g = await request(app).get("/api/models/preview-accounts");
    bodies.push(JSON.stringify(g.body));
    expect(g.body.runtime.agents.luxo.order.anthropic).toEqual([fsub]);
    expect(g.body.runtime.agents.main.configuredModel).toEqual({ primary: "openai/gpt-x" });
    expect(g.body.availableModels.map((x) => x.key)).toContain("anthropic/claude-x");

    // One-time API approval: visible, adds the API key after the subscription, expires.
    const ap = await asg("main", { accounts: { Anthropic: hdc, Gemini: hdg }, models: { primary: "anthropic/claude-x", secondary: "google/gemini-x" }, apiApproval: { Anthropic: true } });
    expect(ap.body.apiApprovals.main.Anthropic.expiresAt).toBeGreaterThan(Date.now());
    m = readDb(db("main"));
    const aapi = Object.keys(m.profiles).find((k) => /^anthropic:hdp-.*-api$/.test(k));
    expect(m.order.anthropic).toEqual([sub, aapi]);
    // Expire it: store approval in the past and run the expiry sweep.
    const storeFile = path.join(shm, "hd-models-preview-v6", "accounts");
    const st = JSON.parse(fs.readFileSync(storeFile, "utf8"));
    st.apiApprovals.main.Anthropic = Date.now() - rtMod.kApprovalMs - 1;
    fs.writeFileSync(storeFile, JSON.stringify(st));
    ({ app } = mk());
    const reg2 = mk();
    reg2.reg.expire();
    m = readDb(db("main"));
    expect(m.order.anthropic).toEqual([sub]);
    expect(m.profiles[aapi]).toBeUndefined();

    // Restart: a new instance on the same stores changes nothing.
    const snap = { cfg: fs.readFileSync(path.join(oc, "openclaw.json"), "utf8"), main: readDb(db("main")), luxo: readDb(db("luxo")), store: fs.readFileSync(storeFile, "utf8"), baseline: fs.readFileSync(baselineFile, "utf8") };
    for (let i = 0; i < 2; i++) {
      ({ app } = mk());
      expect((await request(app).get("/api/models/preview-accounts")).status).toBe(200);
    }
    expect(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8")).toBe(snap.cfg);
    expect(readDb(db("main"))).toEqual(snap.main);
    expect(readDb(db("luxo"))).toEqual(snap.luxo);
    expect(fs.readFileSync(storeFile, "utf8")).toBe(snap.store);
    expect(fs.readFileSync(baselineFile, "utf8")).toBe(snap.baseline);

    // Clearing main restores its configured model and removes its managed profiles.
    const clr = await asg("main", { accounts: {}, models: null });
    expect(clr.status).toBe(200);
    m = readDb(db("main"));
    expect(Object.keys(m.profiles).some((k) => k.includes(":hdp-"))).toBe(false);
    expect(m.order).toBeUndefined();
    expect(cfg().agents.entries.main.model).toEqual({ primary: "openai/gpt-x" });
    l = readDb(db("luxo"));
    expect(l.order).toEqual({ openai: [], anthropic: [fsub], google: [] }); // Telegram 800: non-main None is always an explicit block
    // Removing the FB account clears Luxo fully.
    await post(app, { action: "remove", id: fbc });
    await asg("luxo", { accounts: {}, models: null });
    l = readDb(db("luxo"));
    expect(Object.keys(l.profiles).some((k) => k.includes(":hdp-"))).toBe(false);
    expect(l.order).toEqual({ openai: [], anthropic: [], google: [] });
    expect(cfg().agents.entries.luxo.model).toBeUndefined();

    // No secret in any response or in openclaw.json.
    expect(bodies.join("\n")).not.toContain(FAKE);
    expect(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8")).not.toContain(FAKE);
  });

  it("shared defaults feed only feature key settings, never agent credentials", async () => {
    const { app } = mk();
    const hdo = await account(app, "HD OpenAI", "Human Decode", "OpenAI", ["api_key"]);
    const hdo2 = await account(app, "HD OpenAI 2", "Human Decode", "OpenAI", ["api_key"]);
    const fbg = await account(app, "FB Gemini", "Full Beaker", "Gemini", ["api_key"]);
    const sub = await account(app, "HD Codexless", "Human Decode", "OpenAI", []);
    expect((await post(app, { action: "sharedDefault", provider: "Gemini", account: hdo })).status).toBe(400);
    expect((await post(app, { action: "sharedDefault", provider: "OpenAI", account: sub })).status).toBe(400);
    expect((await post(app, { action: "sharedDefault", feature: "TTS", account: hdo })).status).toBe(400);
    expect((await post(app, { action: "sharedDefault", provider: "OpenAI", account: hdo })).status).toBe(200);
    const r = await post(app, { action: "sharedDefault", provider: "Gemini", account: fbg });
    expect(r.body.sharedDefaults).toEqual({ OpenAI: hdo, Anthropic: null, Gemini: fbg });
    let c = cfg();
    expect(c.tts).toMatchObject({ provider: "openai", providers: { openai: { apiKey: { source: "file", provider: "hdpreview", id: "/openai" } } } });
    expect(c.memory.search).toMatchObject({ provider: "openai", remote: { apiKey: { source: "file", provider: "hdpreview", id: "/openai" } } });
    expect(c.plugins.entries.google.config.webSearch.apiKey).toEqual({ source: "file", provider: "hdpreview", id: "/gemini" });
    expect(c.models).toBeUndefined(); // never models.providers.<id>.apiKey
    const sf = c.secrets.providers.hdpreview.path;
    expect(fs.statSync(sf).mode & 0o777).toBe(0o600);
    expect(JSON.parse(fs.readFileSync(sf, "utf8"))).toEqual({ openai: FAKE + "-HD OpenAI-api_key", gemini: FAKE + "-FB Gemini-api_key" });
    // Defaults never become agent profiles or order entries.
    for (const a of ["main", "luxo"]) {
      const d = readDb(db(a));
      expect(Object.keys(d.profiles).filter((k) => k.includes(":hdp-") || k.endsWith(":default"))).toEqual([]);
      expect(JSON.stringify(d.order || {})).not.toContain("hdp-");
    }
    // Changing the default updates the feature key; clearing OpenAI hands TTS/embeddings to Gemini.
    await post(app, { action: "sharedDefault", provider: "OpenAI", account: hdo2 });
    expect(JSON.parse(fs.readFileSync(sf, "utf8")).openai).toBe(FAKE + "-HD OpenAI 2-api_key");
    await post(app, { action: "sharedDefault", provider: "OpenAI", account: null });
    c = cfg();
    expect(c.tts.provider).toBe("google");
    expect(c.memory.search.provider).toBe("gemini");
    expect(JSON.parse(fs.readFileSync(sf, "utf8"))).toEqual({ gemini: FAKE + "-FB Gemini-api_key" });
    // Removing the account clears its default; nothing left restores the baseline.
    await post(app, { action: "remove", id: fbg });
    const c2 = cfg();
    expect(c2.tts).toBeUndefined();
    expect(c2.memory).toBeUndefined();
    expect(c2.plugins).toBeUndefined();
    expect(c2.secrets).toBeUndefined();
    expect(fs.existsSync(sf)).toBe(false);
    expect(JSON.stringify(c2)).not.toContain(FAKE);
    expect(bodies.join("\n")).not.toContain(FAKE);
  });

  it("blocks a gateway login in main's store for other agents without an account", async () => {
    seedDb(db("main"), { ...fixture, "anthropic:manual": { type: "token", provider: "anthropic", token: FAKE + "-gw" } });
    const { app } = mk();
    await account(app, "FB Gemini", "Full Beaker", "Gemini", ["api_key"]);
    const l = readDb(db("luxo"));
    expect(l.order).toEqual({ openai: [], anthropic: [], google: [] });
    expect(readDb(db("main")).order).toBeUndefined(); // main keeps its own gateway logins when it has no account
    expect(bodies.join("\n")).not.toContain(FAKE);
  });

  it("Telegram 800: unmapped agents are blocked; company selector maps an HD agent to only its own accounts (OpenClaw resolver)", async () => {
    seedDb(db("research"), { ...fixture });
    seedDb(db("development"), { ...fixture });
    const c0 = JSON.parse(fs.readFileSync(path.join(oc, "openclaw.json"), "utf8"));
    c0.agents.entries.development = { name: "Eve", model: { primary: "openai/gpt-x" } };
    fs.writeFileSync(path.join(oc, "openclaw.json"), JSON.stringify(c0));
    const { app } = mk();
    const edna = await account(app, "Edna Claude", "Human Decode", "Anthropic", ["setup_token"]);
    const eve = await account(app, "Eve Claude", "Human Decode", "Anthropic", ["setup_token", "api_key"]);
    expect((await post(app, { action: "assign", agent: "main", accounts: { Anthropic: edna } })).status).toBe(200);
    let v = (await request(app).get("/api/models/preview-accounts")).body;
    expect(v.catalog.companyNames).toEqual(["Human Decode", "Full Beaker", "Clover", "Honeycomb"]);
    expect(v.catalog.companies).toMatchObject({ main: "Human Decode", luxo: "Full Beaker", research: null, development: null });
    // Unmapped: explicit empty orders for all three providers; assign is refused.
    for (const a of ["research", "development"]) expect(readDb(db(a)).order).toEqual({ openai: [], anthropic: [], google: [] });
    expect(v.runtime.agents.research).toMatchObject({ mapped: false, company: null, order: { openai: [], anthropic: [], google: [] } });
    expect((await post(app, { action: "assign", agent: "research", accounts: { Anthropic: edna } })).status).toBe(400);
    // Selector validation: main fixed, unknown company and unknown agent refused.
    expect((await post(app, { action: "setCompany", agent: "main", company: "Full Beaker" })).status).toBe(400);
    expect((await post(app, { action: "setCompany", agent: "research", company: "Acme" })).status).toBe(400);
    expect((await post(app, { action: "setCompany", agent: "ghost", company: "Human Decode" })).status).toBe(400);
    expect((await post(app, { action: "setCompany", agent: "research", company: "Clover", extra: 1 })).status).toBe(400);
    // Map Eve to Human Decode and give her her own account.
    expect((await post(app, { action: "setCompany", agent: "development", company: "Human Decode" })).status).toBe(200);
    const fileMap = JSON.parse(fs.readFileSync(path.join(data, ".hd-preview-companies-v1.json"), "utf8"));
    expect(fileMap).toEqual({ schema: 1, agents: { main: "Human Decode", luxo: "Full Beaker", development: "Human Decode" } });
    expect((await post(app, { action: "assign", agent: "development", accounts: { Anthropic: eve }, models: { primary: "anthropic/claude-x", secondary: null } })).status).toBe(200);
    // Models are offered only from Provider accounts: no HD OpenAI account, so an OpenAI model is refused
    // even though a gateway OpenAI login exists in main's store.
    expect((await post(app, { action: "assign", agent: "development", accounts: { Anthropic: eve }, models: { primary: "openai/gpt-x", secondary: null } })).status).toBe(400);
    v = (await request(app).get("/api/models/preview-accounts")).body;
    expect(v.logins.company["Human Decode"]).toEqual(["Anthropic"]);
    const eveSub = "anthropic:hdp-" + eve.replace(/-/g, "").slice(0, 8) + "-sub";
    const ednaSub = "anthropic:hdp-" + edna.replace(/-/g, "").slice(0, 8) + "-sub";
    expect(readDb(db("development")).order).toEqual({ openai: [], anthropic: [eveSub], google: [] });
    expect(cfg().agents.entries.development.model).toEqual({ primary: "anthropic/claude-x", fallbacks: [] });
    // OpenClaw 2026.12.15's own resolver over the agent's store merged with main's (read-through).
    const dist = path.join(__dirname, "../../node_modules/openclaw/dist");
    const file = fs.readdirSync(dist).find((f) => /^order-.*\.mjs$/.test(f) && fs.readFileSync(path.join(dist, f), "utf8").includes("function resolveAuthProfileOrder("));
    const mod = await import(path.join(dist, file));
    const resolve = Object.values(mod).find((f) => typeof f === "function" && f.name === "resolveAuthProfileOrder");
    const main = readDb(db("main"));
    const merged = (a) => { const s = readDb(db(a)); return { version: 1, profiles: { ...main.profiles, ...s.profiles }, order: s.order ?? main.order, usageStats: {} }; };
    const cfgNow = cfg();
    const res = (a, provider) => resolve({ cfg: cfgNow, store: merged(a), provider });
    for (const prov of ["anthropic", "openai", "google"]) expect(res("research", prov)).toEqual([]);
    expect(res("development", "anthropic")).toEqual([eveSub]);
    expect(res("development", "openai")).toEqual([]);
    expect(res("development", "google")).toEqual([]);
    expect(res("main", "anthropic")).toEqual([ednaSub]);
    expect(res("main", "anthropic")).not.toContain(eveSub);
    // Unmapping again drops Eve's selections and blocks her; her baseline model returns.
    expect((await post(app, { action: "setCompany", agent: "development", company: null })).status).toBe(200);
    expect(readDb(db("development")).order).toEqual({ openai: [], anthropic: [], google: [] });
    expect(Object.keys(readDb(db("development")).profiles).some((k) => k.includes(":hdp-"))).toBe(false);
    expect(cfg().agents.entries.development.model).toEqual({ primary: "openai/gpt-x" });
    expect(bodies.join("\n")).not.toContain(FAKE);
  });

  it("account-managed env keys: staging only", () => {
    const env = { ...kStaging, ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "y", GEMINI_API_KEY: "z", ELEVENLABS_API_KEY: "e" };
    expect(rtMod.stripAccountManagedEnv(env)).toEqual({ ...kStaging, ELEVENLABS_API_KEY: "e" });
    expect(rtMod.stripAccountManagedEnv({ ANTHROPIC_API_KEY: "x" })).toEqual({ ANTHROPIC_API_KEY: "x" });
    expect(rtMod.isAccountManagedProvider("anthropic", kStaging)).toBe(true);
    expect(rtMod.isAccountManagedProvider("mistral", kStaging)).toBe(false);
    expect(rtMod.isAccountManagedEnvKey("OPENAI_API_KEY", {})).toBe(false);
  });
});
