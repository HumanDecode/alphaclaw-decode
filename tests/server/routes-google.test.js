const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const request = require("supertest");
const { registerGoogleRoutes } = require("../../lib/server/routes/google");
const { createGoogleClientCredentials } = require("../../lib/server/google-clients");

let root, app, gogCmd, credentialsPath;
const hd = { email: "one@decode.example", clientId: "hd-synthetic", clientSecret: "hd-secret" };
const fb = { email: "two@beaker.example", client: "fullbeaker", clientId: "fb-synthetic", clientSecret: "fb-secret" };
const save = (body) => request(app).post("/api/google/credentials").send(body);
const list = () => request(app).get("/api/google/accounts");

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "google-route-test-"));
  credentialsPath = (client = "default") => path.join(root, client === "default"
    ? "credentials.json" : `credentials-${client}.json`);
  app = express();
  app.use(express.json());
  gogCmd = vi.fn(async () => ({ ok: true, stdout: '{"accounts":[]}' }));
  registerGoogleRoutes({
    app, fs, gogCmd,
    getBaseUrl: () => "https://setup.example",
    isGatewayRunning: async () => true,
    readGoogleCredentials(client) {
      if (!fs.existsSync(credentialsPath(client))) return {};
      const { web } = JSON.parse(fs.readFileSync(credentialsPath(client)));
      return { clientId: web.client_id, clientSecret: web.client_secret };
    },
    constants: {
      GOG_CONFIG_DIR: root, GOG_STATE_PATH: path.join(root, "state.json"),
      gogClientCredentialsPath: credentialsPath, kMaxGoogleAccounts: 5,
      BASE_SCOPES: ["openid"], SCOPE_MAP: {}, REVERSE_SCOPE_MAP: {},
      OPENCLAW_DIR: root, WORKSPACE_DIR: path.join(root, "workspace"),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

it("keeps the legacy default and Full Beaker credentials separate through onboarding and OAuth start", async () => {
  const first = await save(hd).expect(200);
  const original = fs.readFileSync(credentialsPath());
  const second = await save(fb).expect(200);
  expect(first.body.account.client).toBe("default");
  expect(second.body.account.client).toBe("fullbeaker");
  expect(fs.readFileSync(credentialsPath())).toEqual(original);
  expect(fs.statSync(credentialsPath("fullbeaker")).mode & 0o777).toBe(0o600);
  const accounts = await list();
  expect(accounts.body.companyClients).toEqual([
    { client: "default", hasCredentials: true },
    { client: "fullbeaker", hasCredentials: true },
  ]);
  for (const [account, credentials] of [[first.body.account, hd], [second.body.account, fb]]) {
    const start = await request(app).get("/auth/google/start").query({ accountId: account.id }).expect(302);
    const url = new URL(start.headers.location);
    expect(url.searchParams.get("client_id")).toBe(credentials.clientId);
    expect(JSON.parse(Buffer.from(url.searchParams.get("state"), "base64url")).client).toBe(account.client);
  }
});

it("blocks a replacement, warns about all bound accounts and leaves state, credentials and tokens alone", async () => {
  await save(hd).expect(200);
  await save({ ...hd, email: "second@decode.example" }).expect(200);
  const paths = [credentialsPath(), path.join(root, "state.json")];
  const before = paths.map((file) => fs.readFileSync(file));
  const blocked = await save({ ...fb, client: "default" }).expect(409);
  expect(blocked.body.affectedAccounts.map(({ email }) => email)).toEqual([hd.email, "second@decode.example"]);
  expect(blocked.body.error).toContain(hd.email);
  expect(blocked.body.error).not.toContain(hd.clientSecret);
  expect(paths.map((file) => fs.readFileSync(file))).toEqual(before);
  expect(gogCmd).not.toHaveBeenCalled();
});

it("reuses existing credentials with no token removal, and does not reassign an existing account", async () => {
  const first = await save(hd).expect(200);
  await save(fb).expect(200);
  const same = await save({ ...hd, email: hd.email.toUpperCase() }).expect(200);
  expect(same.body.accountId).toBe(first.body.accountId);
  const added = await request(app).post("/api/google/accounts")
    .send({ client: fb.client, email: hd.email }).expect(200);
  expect(added.body.account.client).toBe(fb.client);
  expect(added.body.account.id).not.toBe(first.body.accountId);
  await request(app).post("/api/google/accounts")
    .send({ client: fb.client, email: hd.email, accountId: first.body.accountId }).expect(400);
  expect(gogCmd).not.toHaveBeenCalled();
});

it("rejects duplicate company OAuth app IDs and unknown new client names", async () => {
  await save(hd).expect(200);
  await save({ ...fb, clientId: hd.clientId }).expect(409);
  await save({ ...fb, client: "unknown" }).expect(400);
  expect(fs.existsSync(credentialsPath("fullbeaker"))).toBe(false);
});

it("uses Full Beaker credentials and token bucket in the mocked callback and warns if auth no longer verifies", async () => {
  const saved = await save(fb).expect(200);
  const start = await request(app).get("/auth/google/start").query({ accountId: saved.body.accountId });
  const state = new URL(start.headers.location).searchParams.get("state");
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "fake", refresh_token: "fake-refresh" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ email: fb.email, verified_email: true }) });
  vi.stubGlobal("fetch", fetch);
  const callback = await request(app).get("/auth/google/callback").query({ code: "fake-code", state }).expect(200);
  expect(callback.text).toContain("Google connected!");
  expect(fetch.mock.calls[0][1].body.get("client_id")).toBe(fb.clientId);
  expect(gogCmd.mock.calls[0][0]).toMatch(/--client "fullbeaker" auth tokens import/);
  const accounts = await list();
  expect(accounts.body.accounts[0]).toMatchObject({ authenticated: false, warning: expect.stringContaining("no longer verifies") });
});

it("never replaces a credential file at the atomic creation boundary", () => {
  const target = credentialsPath();
  fs.writeFileSync(target, "existing file");
  expect(() => createGoogleClientCredentials({
    fs, directory: root, target, clientId: fb.clientId, clientSecret: fb.clientSecret, redirectUri: "https://setup.example",
  })).toThrow(/EEXIST/);
  expect(fs.readFileSync(target, "utf8")).toBe("existing file");
  expect(fs.readdirSync(root)).toEqual(["credentials.json"]);
});

it("does not import a token if the Google consent account differs from the configured email", async () => {
  const saved = await save(fb).expect(200);
  const start = await request(app).get("/auth/google/start").query({ accountId: saved.body.accountId });
  const state = new URL(start.headers.location).searchParams.get("state");
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "fake", refresh_token: "fake-refresh" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ email: hd.email, verified_email: true }) }));
  const callback = await request(app).get("/auth/google/callback").query({ code: "fake-code", state });
  expect(callback.text).toContain("different or unverified account");
  expect(gogCmd).not.toHaveBeenCalled();
});
