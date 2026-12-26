const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const request = require("supertest");
const register = require("../../lib/server/routes/preview-accounts");
const { declareInstance } = require("../../lib/server/provider-accounts-instance");
const declare = (root) => { fs.writeFileSync(path.join(root, "openclaw.json"), "{}"); declareInstance({ dataDir: root, openclawDir: root, env: { ALPHACLAW_INSTANCE_SERVER: String(process.pid) } }); };

const kOrigin = "https://staging.test";
const FAKE = "FAKE-canary-7f3a";

const mkApp = (root, extra = {}) => {
  const app = express();
  app.use(express.json());
  const fetchImpl = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ access_token: "h.e30.s", refresh_token: FAKE + "-refresh", expires_in: 3600 }),
  }));
  const reg = register(app, { storeDir: path.join(root, "store"), dataDir: root, openclawDir: root, featureOn: true, origin: kOrigin, fetch: fetchImpl, env: {}, runtime: false, noTimer: true, ...extra });
  return { app, fetchImpl, reg };
};
const post = (app, body) => request(app).post("/api/models/preview-accounts").set("Origin", kOrigin).send(body);

describe("preview provider account bundles", () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "pa-")); declare(root); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("registers on any instance; writes need an Origin matching the request host", async () => {
    const app = express();
    app.use(express.json());
    expect(register(app, { storeDir: path.join(root, "store"), dataDir: root, openclawDir: root, featureOn: true, env: { RAILWAY_SERVICE_ID: "prod" }, runtime: false, noTimer: true })).not.toBeNull();
    const body = { action: "create", name: "A", company: "Human Decode", provider: "Gemini" };
    expect((await request(app).post("/api/models/preview-accounts").set("Host", "a.example").set("Origin", "https://b.example").send(body)).status).toBe(403);
    expect((await request(app).post("/api/models/preview-accounts").set("Host", "a.example").send(body)).status).toBe(403);
    expect((await request(app).post("/api/models/preview-accounts").set("Host", "a.example").set("Origin", "https://a.example").send(body)).status).toBe(200);
  });

  it("creates bundles and sets slots independently without readback", async () => {
    const { app } = mkApp(root);
    const a = await post(app, { action: "create", name: "HD OpenAI A", company: "Human Decode", provider: "OpenAI" });
    expect(a.status).toBe(200);
    const id = a.body.created;
    expect(a.body.accounts[0].slots).toEqual({ codex_oauth: { set: false }, api_key: { set: false } });
    const b = await post(app, { action: "setSlot", id, slot: "api_key", secret: FAKE });
    expect(b.body.accounts[0].slots.api_key.set).toBe(true);
    expect(b.body.accounts[0].slots.codex_oauth.set).toBe(false);
    expect(JSON.stringify(b.body)).not.toContain(FAKE);
    expect((await post(app, { action: "setSlot", id, slot: "codex_oauth", secret: FAKE })).status).toBe(400);
    expect((await post(app, { action: "setSlot", id, slot: "setup_token", secret: FAKE })).status).toBe(400);
    const g = await request(app).get("/api/models/preview-accounts");
    expect(JSON.stringify(g.body)).not.toContain(FAKE);
    const c = await post(app, { action: "clearSlot", id, slot: "api_key" });
    expect(c.body.accounts[0].slots.api_key.set).toBe(false);
  });

  it("rejects writes without the configured origin", async () => {
    const { app } = mkApp(root);
    const r = await request(app).post("/api/models/preview-accounts").send({ action: "create" });
    expect(r.status).toBe(403);
  });

  it("starts Codex OAuth bound to one account and never touches anything else", async () => {
    const { app, fetchImpl } = mkApp(root);
    const a = (await post(app, { action: "create", name: "A", company: "Human Decode", provider: "OpenAI" })).body.created;
    const b = (await post(app, { action: "create", name: "B", company: "Human Decode", provider: "OpenAI" })).body.created;
    const s = await post(app, { action: "oauthStart", id: a });
    const u = new URL(s.body.authUrl);
    expect(u.origin + u.pathname).toBe("https://auth.openai.com/oauth/authorize");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost:1455/auth/callback");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    const state = u.searchParams.get("state");
    const input = `http://localhost:1455/auth/callback?code=abc&state=${state}`;
    expect((await post(app, { action: "oauthExchange", id: b, input })).status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
    const ok = await post(app, { action: "oauthExchange", id: a, input });
    expect(ok.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const acct = ok.body.accounts.find((x) => x.id === a);
    expect(acct.slots.codex_oauth.set).toBe(true);
    expect(ok.body.accounts.find((x) => x.id === b).slots.codex_oauth.set).toBe(false);
    expect(JSON.stringify(ok.body)).not.toContain(FAKE);
    expect((await post(app, { action: "oauthExchange", id: a, input })).status).toBe(400);
    expect((await post(app, { action: "oauthStart", id: (await post(app, { action: "create", name: "G", company: "Human Decode", provider: "Gemini" })).body.created })).status).toBe(400);
  });

  it("assigns one optional account per provider, no model or credential choice", async () => {
    const { app } = mkApp(root);
    const anth = (await post(app, { action: "create", name: "Claude HD", company: "Human Decode", provider: "Anthropic" })).body.created;
    const gem = (await post(app, { action: "create", name: "Gemini HD", company: "Human Decode", provider: "Gemini" })).body.created;
    const fb = (await post(app, { action: "create", name: "Gemini FB", company: "Full Beaker", provider: "Gemini" })).body.created;
    const empty = (await post(app, { action: "create", name: "Claude empty", company: "Human Decode", provider: "Anthropic" })).body.created;
    await post(app, { action: "setSlot", id: anth, slot: "api_key", secret: FAKE });
    await post(app, { action: "setSlot", id: gem, slot: "api_key", secret: FAKE });
    const s = await post(app, { action: "setSlot", id: fb, slot: "api_key", secret: FAKE });
    const byId = (body, id) => body.accounts.find((x) => x.id === id);
    expect(s.body.catalog.providers.OpenAI).toEqual({ slots: ["codex_oauth", "api_key"] });
    expect(byId(s.body, anth).order).toEqual([
      { slot: "setup_token", label: "Subscription", set: false },
      { slot: "api_key", label: "API key", set: true },
    ]);
    expect(byId(s.body, gem).order).toEqual([{ slot: "api_key", label: "API key", set: true }]);
    const assign = (extra) => post(app, { action: "assign", agent: "main", ...extra });
    // Model, role and credential fields are rejected.
    expect((await assign({ accounts: { Anthropic: anth }, primary: { model: "Claude Opus", account: anth } })).status).toBe(400);
    expect((await assign({ accounts: { Anthropic: anth }, model: "Claude Opus" })).status).toBe(400);
    expect((await assign({ accounts: { Anthropic: anth }, credential: "api_key" })).status).toBe(400);
    expect((await assign({ accounts: { Anthropic: { id: anth, credential: "api_key" } } })).status).toBe(400);
    expect((await assign({ accounts: { Mistral: anth } })).status).toBe(400);
    // Wrong provider slot, cross-company and empty accounts rejected.
    expect((await assign({ accounts: { OpenAI: anth } })).status).toBe(400);
    expect((await assign({ accounts: { Gemini: fb } })).status).toBe(400);
    expect((await assign({ accounts: { Anthropic: empty } })).status).toBe(400);
    // Each provider optional: Anthropic + Gemini set, OpenAI None.
    const ok = await assign({ accounts: { OpenAI: null, Anthropic: anth, Gemini: gem } });
    expect(ok.status).toBe(200);
    expect(ok.body.assignments.main).toEqual({ OpenAI: null, Anthropic: { account: anth, ready: true }, Gemini: { account: gem, ready: true } });
    expect(ok.body.pairs).toBeUndefined();
    const only = await assign({ accounts: { Gemini: gem } });
    expect(only.body.assignments.main).toEqual({ OpenAI: null, Anthropic: null, Gemini: { account: gem, ready: true } });
    const none = await assign({ accounts: {} });
    expect(none.body.assignments.main).toEqual({ OpenAI: null, Anthropic: null, Gemini: null });
    const luxo = await post(app, { action: "assign", agent: "luxo", accounts: { Gemini: fb } });
    expect(luxo.body.assignments.luxo.Gemini).toEqual({ account: fb, ready: true });
    await assign({ accounts: { Anthropic: anth, Gemini: gem } });
    const cleared = await post(app, { action: "clearSlot", id: anth, slot: "api_key" });
    expect(cleared.body.assignments.main.Anthropic).toEqual({ account: anth, ready: false });
    expect(JSON.stringify(cleared.body)).not.toContain(FAKE);
    const removed = await post(app, { action: "remove", id: anth });
    expect(removed.body.assignments.main).toEqual({ OpenAI: null, Anthropic: null, Gemini: { account: gem, ready: true } });
    expect(removed.body.assignments.luxo.Gemini.account).toBe(fb);
  });

  it("persists on the data volume: 0700/0600, survives re-registration untouched, mismatch stops", async () => {
    let { app } = mkApp(root);
    const id = (await post(app, { action: "create", name: "HD Claude", company: "Human Decode", provider: "Anthropic" })).body.created;
    await post(app, { action: "setSlot", id, slot: "setup_token", secret: FAKE });
    const dir = path.join(root, "store");
    const file = path.join(dir, "accounts");
    expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const before = { body: fs.readFileSync(file, "utf8"), mtime: fs.statSync(file).mtimeMs };
    for (let i = 0; i < 2; i++) {
      ({ app } = mkApp(root));
      const g = await request(app).get("/api/models/preview-accounts");
      expect(g.body.accounts.map((a) => a.name)).toEqual(["HD Claude"]);
      expect(JSON.stringify(g.body)).not.toContain(FAKE);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(before.body);
    expect(fs.statSync(file).mtimeMs).toBe(before.mtime);
    fs.writeFileSync(file, JSON.stringify({ schema: 99, accounts: [], assignments: {} }));
    ({ app } = mkApp(root));
    expect((await request(app).get("/api/models/preview-accounts")).status).toBe(503);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).schema).toBe(99);
  });

  it("clear all removes every account, selection and default; extra fields refused", async () => {
    const { app } = mkApp(root);
    const g = (await post(app, { action: "create", name: "HD Gemini", company: "Human Decode", provider: "Gemini" })).body.created;
    await post(app, { action: "setSlot", id: g, slot: "api_key", secret: FAKE });
    await post(app, { action: "sharedDefault", provider: "Gemini", account: g });
    await post(app, { action: "assign", agent: "main", accounts: { Gemini: g } });
    expect((await post(app, { action: "clearAll", id: g })).status).toBe(400);
    const r = await post(app, { action: "clearAll" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ accounts: [], assignments: {}, models: {}, apiApprovals: {} });
    expect(r.body.sharedDefaults).toEqual({ OpenAI: null, Anthropic: null, Gemini: null });
    expect(fs.readFileSync(path.join(root, "store", "accounts"), "utf8")).not.toContain(FAKE);
  });
});
