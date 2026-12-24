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

  it("assigns model + account only, with a fixed subscription-then-API order", async () => {
    const { app } = mkApp(root);
    const anth = (await post(app, { action: "create", name: "Claude HD", company: "Human Decode", provider: "Anthropic" })).body.created;
    const gem = (await post(app, { action: "create", name: "Gemini HD", company: "Human Decode", provider: "Gemini" })).body.created;
    const fb = (await post(app, { action: "create", name: "Gemini FB", company: "Full Beaker", provider: "Gemini" })).body.created;
    const empty = (await post(app, { action: "create", name: "Claude empty", company: "Human Decode", provider: "Anthropic" })).body.created;
    await post(app, { action: "setSlot", id: anth, slot: "api_key", secret: FAKE });
    await post(app, { action: "setSlot", id: gem, slot: "api_key", secret: FAKE });
    const s = await post(app, { action: "setSlot", id: fb, slot: "api_key", secret: FAKE });
    const byId = (body, id) => body.accounts.find((x) => x.id === id);
    expect(byId(s.body, anth).order).toEqual([
      { slot: "setup_token", label: "Subscription", set: false },
      { slot: "api_key", label: "API key", set: true },
    ]);
    expect(byId(s.body, gem).order).toEqual([{ slot: "api_key", label: "API key", set: true }]);
    const pair = (p) => ({ action: "assign", agent: "main", primary: { model: "Claude Opus", account: anth, ...p }, secondary: { model: "Gemini Pro", account: gem } });
    // Any credential field is rejected: agents never pick a credential.
    expect((await post(app, pair({ credential: "api_key" }))).status).toBe(400);
    expect((await post(app, pair({ credential: "setup_token" }))).status).toBe(400);
    // Cross-company account rejected.
    expect((await post(app, { action: "assign", agent: "main", primary: { model: "Claude Opus", account: anth }, secondary: { model: "Gemini Pro", account: fb } })).status).toBe(400);
    // Account with no credentials rejected.
    expect((await post(app, { action: "assign", agent: "main", primary: { model: "Claude Opus", account: empty }, secondary: { model: "Gemini Pro", account: gem } })).status).toBe(400);
    const ok = await post(app, pair({}));
    expect(ok.status).toBe(200);
    expect(ok.body.pairs.main.primary).toEqual({ model: "Claude Opus", account: anth, provider: "Anthropic", ready: true });
    expect(JSON.stringify(ok.body.pairs)).not.toContain("credential");
    const sub = await post(app, { action: "setSlot", id: anth, slot: "setup_token", secret: FAKE });
    expect(byId(sub.body, anth).order.map((o) => o.set)).toEqual([true, true]);
    await post(app, { action: "clearSlot", id: anth, slot: "setup_token" });
    const cleared = await post(app, { action: "clearSlot", id: anth, slot: "api_key" });
    expect(cleared.body.pairs.main.primary.ready).toBe(false);
    expect(JSON.stringify(cleared.body)).not.toContain(FAKE);
    const removed = await post(app, { action: "remove", id: anth });
    expect(removed.body.pairs.main).toBeUndefined();
  });

  it("one-time guard: migrates v2 once, never rewrites on restart, stops on mismatch", async () => {
    fs.mkdirSync(path.join(root, "hd-models-preview-v1"));
    fs.writeFileSync(path.join(root, "hd-models-preview-v1", "accounts"), "{}");
    fs.mkdirSync(path.join(root, "hd-models-preview-v2"));
    const acct = { id: "a1", name: "Old", company: "Human Decode", provider: "Anthropic", slots: { api_key: { secret: FAKE, setAt: 1 } } };
    const gem = { id: "g1", name: "OldG", company: "Human Decode", provider: "Gemini", slots: { api_key: { secret: FAKE, setAt: 1 } } };
    const v2 = { schema: 2, accounts: [acct, gem], pairs: { main: {
      primary: { model: "Claude Opus", account: "a1", provider: "Anthropic", credential: "api_key" },
      secondary: { model: "Gemini Pro", account: "g1", provider: "Gemini", credential: "api_key" } } } };
    fs.writeFileSync(path.join(root, "hd-models-preview-v2", "accounts"), JSON.stringify(v2));
    fs.writeFileSync(path.join(root, "unrelated"), "keep");
    let { app } = mkApp(root);
    const first = await request(app).get("/api/models/preview-accounts");
    expect(first.status).toBe(200);
    expect(first.body.accounts.map((a) => a.name)).toEqual(["Old", "OldG"]);
    expect(first.body.pairs.main.primary).toEqual({ model: "Claude Opus", account: "a1", provider: "Anthropic", ready: true });
    expect(JSON.stringify(first.body)).not.toContain(FAKE);
    expect(fs.existsSync(path.join(root, "hd-models-preview-v1"))).toBe(false);
    expect(fs.existsSync(path.join(root, "hd-models-preview-v2"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "unrelated"), "utf8")).toBe("keep");
    const file = path.join(root, "hd-models-preview-v3", "accounts");
    const stored = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(stored.schema).toBe(3);
    expect(JSON.stringify(stored.pairs)).not.toContain("credential");
    const before = { body: fs.readFileSync(file, "utf8"), mtime: fs.statSync(file).mtimeMs };
    for (let i = 0; i < 2; i++) {
      ({ app } = mkApp(root));
      expect((await request(app).get("/api/models/preview-accounts")).body.accounts).toHaveLength(2);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(before.body);
    expect(fs.statSync(file).mtimeMs).toBe(before.mtime);
    fs.writeFileSync(file, JSON.stringify({ schema: 99, accounts: [], pairs: {} }));
    ({ app } = mkApp(root));
    expect((await request(app).get("/api/models/preview-accounts")).status).toBe(503);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).schema).toBe(99);
  });

  it("empty store: creates v3 once; malformed v2 stops without creating v3", async () => {
    let { app } = mkApp(root);
    expect((await request(app).get("/api/models/preview-accounts")).body).toMatchObject({ accounts: [], pairs: {} });
    const root2 = fs.mkdtempSync(path.join(os.tmpdir(), "pa-"));
    try {
      fs.mkdirSync(path.join(root2, "hd-models-preview-v2"));
      fs.writeFileSync(path.join(root2, "hd-models-preview-v2", "accounts"), JSON.stringify({ schema: 7 }));
      ({ app } = mkApp(root2));
      expect((await request(app).get("/api/models/preview-accounts")).status).toBe(503);
      expect(fs.existsSync(path.join(root2, "hd-models-preview-v3", "accounts"))).toBe(false);
      expect(fs.existsSync(path.join(root2, "hd-models-preview-v2", "accounts"))).toBe(true);
    } finally { fs.rmSync(root2, { recursive: true, force: true }); }
  });
});
