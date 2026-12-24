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
  const reg = register(app, { force: true, root, requireTmpfs: false, origin: kOrigin, fetch: fetchImpl, env: {}, ...extra });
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

  it("assigns explicit credentials, defaults to subscription and never falls back", async () => {
    const { app } = mkApp(root);
    const anth = (await post(app, { action: "create", name: "Claude HD", company: "Human Decode", provider: "Anthropic" })).body.created;
    const gem = (await post(app, { action: "create", name: "Gemini HD", company: "Human Decode", provider: "Gemini" })).body.created;
    const fb = (await post(app, { action: "create", name: "Gemini FB", company: "Full Beaker", provider: "Gemini" })).body.created;
    await post(app, { action: "setSlot", id: anth, slot: "api_key", secret: FAKE });
    await post(app, { action: "setSlot", id: gem, slot: "api_key", secret: FAKE });
    await post(app, { action: "setSlot", id: fb, slot: "api_key", secret: FAKE });
    // Default credential is the setup token, which is not set: rejected, no API-key fallback.
    expect((await post(app, { action: "assign", agent: "main", primary: { model: "Claude Opus", account: anth }, secondary: { model: "Gemini Pro", account: gem } })).status).toBe(400);
    // Cross-company account rejected.
    expect((await post(app, { action: "assign", agent: "main", primary: { model: "Claude Opus", account: anth, credential: "api_key" }, secondary: { model: "Gemini Pro", account: fb } })).status).toBe(400);
    const ok = await post(app, { action: "assign", agent: "main", primary: { model: "Claude Opus", account: anth, credential: "api_key" }, secondary: { model: "Gemini Pro", account: gem } });
    expect(ok.status).toBe(200);
    expect(ok.body.pairs.main.primary).toMatchObject({ credential: "api_key", ready: true });
    await post(app, { action: "setSlot", id: anth, slot: "setup_token", secret: FAKE });
    const def = await post(app, { action: "assign", agent: "main", primary: { model: "Claude Opus", account: anth }, secondary: { model: "Gemini Pro", account: gem } });
    expect(def.body.pairs.main.primary.credential).toBe("setup_token");
    const cleared = await post(app, { action: "clearSlot", id: anth, slot: "setup_token" });
    expect(cleared.body.pairs.main.primary).toMatchObject({ credential: "setup_token", ready: false });
    const removed = await post(app, { action: "remove", id: anth });
    expect(removed.body.pairs.main).toBeUndefined();
  });

  it("one-time guard: creates once, never rewrites on restart, stops on mismatch, resets v1 only", async () => {
    fs.mkdirSync(path.join(root, "hd-models-preview-v1"));
    fs.writeFileSync(path.join(root, "hd-models-preview-v1", "accounts"), "{}");
    fs.writeFileSync(path.join(root, "unrelated"), "keep");
    let { app } = mkApp(root);
    expect((await request(app).get("/api/models/preview-accounts")).status).toBe(200);
    expect(fs.existsSync(path.join(root, "hd-models-preview-v1"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "unrelated"), "utf8")).toBe("keep");
    await post(app, { action: "create", name: "Keep", company: "Human Decode", provider: "Gemini" });
    const file = path.join(root, "hd-models-preview-v2", "accounts");
    const before = { body: fs.readFileSync(file, "utf8"), mtime: fs.statSync(file).mtimeMs };
    for (let i = 0; i < 2; i++) {
      ({ app } = mkApp(root));
      expect((await request(app).get("/api/models/preview-accounts")).body.accounts).toHaveLength(1);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(before.body);
    expect(fs.statSync(file).mtimeMs).toBe(before.mtime);
    fs.writeFileSync(file, JSON.stringify({ schema: 99, accounts: [], pairs: {} }));
    ({ app } = mkApp(root));
    expect((await request(app).get("/api/models/preview-accounts")).status).toBe(503);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).schema).toBe(99);
  });
});
