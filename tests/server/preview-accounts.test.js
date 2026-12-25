const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const request = require("supertest");
const register = require("../../lib/server/routes/preview-accounts");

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
  const reg = register(app, { force: true, root, requireTmpfs: false, origin: kOrigin, fetch: fetchImpl, env: {}, runtime: false, noTimer: true, ...extra });
  return { app, fetchImpl, reg };
};
const post = (app, body) => request(app).post("/api/models/preview-accounts").set("Origin", kOrigin).send(body);

describe("preview provider account bundles", () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "pa-")); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("does not register outside the staging service", () => {
    const app = express();
    expect(register(app, { env: { RAILWAY_SERVICE_ID: "prod" } })).toBeNull();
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

  it("rejects writes without the staging origin", async () => {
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

  it("one-time guard: migrates v3 once, never rewrites on restart, stops on mismatch", async () => {
    for (const v of ["v1", "v2"]) {
      fs.mkdirSync(path.join(root, "hd-models-preview-" + v));
      fs.writeFileSync(path.join(root, "hd-models-preview-" + v, "accounts"), "{}");
    }
    fs.mkdirSync(path.join(root, "hd-models-preview-v3"));
    const acct = { id: "a1", name: "Old", company: "Human Decode", provider: "Anthropic", slots: { api_key: { secret: FAKE, setAt: 1 } } };
    const gem = { id: "g1", name: "OldG", company: "Human Decode", provider: "Gemini", slots: { api_key: { secret: FAKE, setAt: 1 } } };
    const v3 = { schema: 3, accounts: [acct, gem], pairs: { main: {
      primary: { model: "Claude Opus", account: "a1", provider: "Anthropic" },
      secondary: { model: "Gemini Pro", account: "g1", provider: "Gemini" } } } };
    fs.writeFileSync(path.join(root, "hd-models-preview-v3", "accounts"), JSON.stringify(v3));
    fs.writeFileSync(path.join(root, "unrelated"), "keep");
    let { app } = mkApp(root);
    const first = await request(app).get("/api/models/preview-accounts");
    expect(first.status).toBe(200);
    expect(first.body.accounts.map((a) => a.name)).toEqual(["Old", "OldG"]);
    expect(first.body.assignments.main).toEqual({ OpenAI: null, Anthropic: { account: "a1", ready: true }, Gemini: { account: "g1", ready: true } });
    expect(JSON.stringify(first.body)).not.toContain(FAKE);
    for (const v of ["v1", "v2", "v3"]) expect(fs.existsSync(path.join(root, "hd-models-preview-" + v))).toBe(false);
    expect(fs.readFileSync(path.join(root, "unrelated"), "utf8")).toBe("keep");
    const file = path.join(root, "hd-models-preview-v6", "accounts");
    const stored = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(stored.schema).toBe(6);
    expect(stored).toMatchObject({ models: {}, apiApprovals: {}, sharedDefaults: {} });
    expect(stored.pairs).toBeUndefined();
    expect(JSON.stringify(stored.assignments)).not.toMatch(/model|credential/);
    const before = { body: fs.readFileSync(file, "utf8"), mtime: fs.statSync(file).mtimeMs };
    for (let i = 0; i < 2; i++) {
      ({ app } = mkApp(root));
      expect((await request(app).get("/api/models/preview-accounts")).body.accounts).toHaveLength(2);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(before.body);
    expect(fs.statSync(file).mtimeMs).toBe(before.mtime);
    // A v3 store reappearing after migration is ignored, not re-imported.
    fs.mkdirSync(path.join(root, "hd-models-preview-v3"));
    fs.writeFileSync(path.join(root, "hd-models-preview-v3", "accounts"), JSON.stringify({ ...v3, accounts: [] }));
    ({ app } = mkApp(root));
    expect((await request(app).get("/api/models/preview-accounts")).body.accounts).toHaveLength(2);
    expect(fs.readFileSync(file, "utf8")).toBe(before.body);
    fs.writeFileSync(file, JSON.stringify({ schema: 99, accounts: [], assignments: {} }));
    ({ app } = mkApp(root));
    expect((await request(app).get("/api/models/preview-accounts")).status).toBe(503);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).schema).toBe(99);
  });

  it("migrates a v2 store when no v3 exists", async () => {
    fs.mkdirSync(path.join(root, "hd-models-preview-v2"));
    const acct = { id: "o1", name: "OpenAI old", company: "Full Beaker", provider: "OpenAI", slots: { api_key: { secret: FAKE, setAt: 1 } } };
    const v2 = { schema: 2, accounts: [acct], pairs: { luxo: {
      primary: { model: "GPT-5", account: "o1", provider: "OpenAI", credential: "api_key" },
      secondary: { model: "Gemini Pro", account: "missing", provider: "Gemini", credential: "api_key" } } } };
    fs.writeFileSync(path.join(root, "hd-models-preview-v2", "accounts"), JSON.stringify(v2));
    const { app } = mkApp(root);
    const r = await request(app).get("/api/models/preview-accounts");
    expect(r.body.assignments.luxo).toEqual({ OpenAI: { account: "o1", ready: true }, Anthropic: null, Gemini: null });
  });

  it("migrates v4 once into v6, keeping accounts and assignments, models empty", async () => {
    fs.mkdirSync(path.join(root, "hd-models-preview-v4"));
    const acct = { id: "c1", name: "Claude HD", company: "Human Decode", provider: "Anthropic", slots: { setup_token: { secret: FAKE, setAt: 1 } } };
    const v4 = { schema: 4, accounts: [acct], assignments: { main: { OpenAI: null, Anthropic: "c1", Gemini: null } } };
    fs.writeFileSync(path.join(root, "hd-models-preview-v4", "accounts"), JSON.stringify(v4));
    let { app } = mkApp(root);
    const r = await request(app).get("/api/models/preview-accounts");
    expect(r.body.assignments.main.Anthropic).toEqual({ account: "c1", ready: true });
    expect(r.body.models).toEqual({});
    expect(fs.existsSync(path.join(root, "hd-models-preview-v4"))).toBe(false);
    const file = path.join(root, "hd-models-preview-v6", "accounts");
    const before = fs.readFileSync(file, "utf8");
    fs.mkdirSync(path.join(root, "hd-models-preview-v4"));
    fs.writeFileSync(path.join(root, "hd-models-preview-v4", "accounts"), JSON.stringify({ ...v4, accounts: [] }));
    ({ app } = mkApp(root));
    expect((await request(app).get("/api/models/preview-accounts")).body.accounts).toHaveLength(1);
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });

  it("migrates v5 into v6: a feature choice becomes that provider's shared default", async () => {
    fs.mkdirSync(path.join(root, "hd-models-preview-v5"));
    const o = { id: "o1", name: "HD OpenAI", company: "Human Decode", provider: "OpenAI", slots: { api_key: { secret: FAKE, setAt: 1 } } };
    const v5 = { schema: 5, accounts: [o], assignments: {}, models: { main: { primary: "openai/x", secondary: null } }, apiApprovals: {}, shared: { TTS: "o1", Embeddings: "o1" } };
    fs.writeFileSync(path.join(root, "hd-models-preview-v5", "accounts"), JSON.stringify(v5));
    const { app } = mkApp(root);
    const r = await request(app).get("/api/models/preview-accounts");
    expect(r.body.sharedDefaults).toEqual({ OpenAI: "o1", Anthropic: null, Gemini: null });
    expect(r.body.models.main.primary).toBe("openai/x");
    expect(fs.existsSync(path.join(root, "hd-models-preview-v5"))).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain(FAKE);
  });

  it("empty store: creates v6 once; malformed v3 stops without creating v6", async () => {
    let { app } = mkApp(root);
    expect((await request(app).get("/api/models/preview-accounts")).body).toMatchObject({ accounts: [], assignments: {} });
    const root2 = fs.mkdtempSync(path.join(os.tmpdir(), "pa-"));
    try {
      fs.mkdirSync(path.join(root2, "hd-models-preview-v3"));
      fs.writeFileSync(path.join(root2, "hd-models-preview-v3", "accounts"), JSON.stringify({ schema: 7 }));
      ({ app } = mkApp(root2));
      expect((await request(app).get("/api/models/preview-accounts")).status).toBe(503);
      expect(fs.existsSync(path.join(root2, "hd-models-preview-v6", "accounts"))).toBe(false);
      expect(fs.existsSync(path.join(root2, "hd-models-preview-v3", "accounts"))).toBe(true);
    } finally { fs.rmSync(root2, { recursive: true, force: true }); }
  });
});
