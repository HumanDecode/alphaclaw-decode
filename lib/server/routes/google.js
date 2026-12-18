const path = require("node:path");
const {
  kDefaultGoogleClient,
  kDefaultGoogleScopes,
  createGoogleAccountId,
  readGoogleState,
  writeGoogleState,
  listGoogleAccounts,
  getGoogleAccountById,
  getGoogleAccountByEmailAndClient,
  upsertGoogleAccount,
  removeGoogleAccount,
} = require("../google-state");
const {
  kCompanyGoogleClients,
  isGoogleClientName,
  createGoogleClientCredentials,
} = require("../google-clients");
const { syncBootstrapPromptFiles } = require("../onboarding/workspace");
const { installGogCliSkill } = require("../gog-skill");
const { parseJsonSafe } = require("../utils/json");
const { quoteShellArg } = require("../utils/shell");

const uniqueServiceLabels = (scopes) =>
  Array.from(
    new Set(
      (scopes || [])
        .map((scope) => String(scope || "").split(":")[0])
        .filter(Boolean),
    ),
  );

const registerGoogleRoutes = ({
  app,
  fs,
  isGatewayRunning,
  gogCmd,
  getBaseUrl,
  readGoogleCredentials,
  getApiEnableUrl,
  constants,
}) => {
  const {
    GOG_CONFIG_DIR,
    GOG_STATE_PATH,
    API_TEST_COMMANDS,
    BASE_SCOPES,
    SCOPE_MAP,
    REVERSE_SCOPE_MAP,
    kMaxGoogleAccounts,
    gogClientCredentialsPath,
  } = constants;

  const readState = () => readGoogleState({ fs, statePath: GOG_STATE_PATH });
  const saveState = (state) => writeGoogleState({ fs, statePath: GOG_STATE_PATH, state });
  const syncBootstrapTools = (req) => {
    try {
      syncBootstrapPromptFiles({
        fs,
        workspaceDir: constants.WORKSPACE_DIR,
        baseUrl: getBaseUrl(req),
      });
    } catch {}
    try {
      installGogCliSkill({ fs, openclawDir: constants.OPENCLAW_DIR });
    } catch {}
  };

  const listAuthenticatedAccounts = async (state) => {
    const configuredClients = new Set([kDefaultGoogleClient]);
    listGoogleAccounts(state).forEach((account) => {
      const client = String(account.client || kDefaultGoogleClient).trim() || kDefaultGoogleClient;
      configuredClients.add(client);
    });
    const combined = [];
    const checkedClients = new Set();
    for (const client of configuredClients) {
      const command =
        `--client ${quoteShellArg(client)} auth list --json --check`;
      const result = await gogCmd(command, { quiet: true });
      if (!result.ok) continue;
      const parsed = parseJsonSafe(result.stdout, {});
      if (!Array.isArray(parsed?.accounts)) continue;
      checkedClients.add(client);
      const accounts = parsed.accounts;
      accounts.forEach((entry) => {
        combined.push({
          ...entry,
          client: String(entry.client || client || kDefaultGoogleClient).trim() || kDefaultGoogleClient,
        });
      });
    }
    return { authenticatedAccounts: combined, checkedClients };
  };

  const accountIsAuthenticated = ({ account, authenticatedAccounts }) =>
    authenticatedAccounts.some(
      (entry) =>
        String(entry.email || "").trim().toLowerCase() === String(account.email || "").trim().toLowerCase() &&
        String(entry.client || kDefaultGoogleClient).trim() === String(account.client || kDefaultGoogleClient).trim() &&
        (entry.valid !== false),
    );

  const getSelectedAccount = ({ state, accountId, fallbackToFirst = true }) => {
    if (accountId) {
      return getGoogleAccountById(state, accountId);
    }
    return fallbackToFirst ? listGoogleAccounts(state)[0] || null : null;
  };

  const prepareAccount = ({ state, body, email, client }) => {
    const accountId = String(body.accountId || "").trim();
    const existing = accountId ? getGoogleAccountById(state, accountId) : null;
    if (accountId && !existing) throw new Error("Google account not found");
    if (existing && (existing.client !== client ||
        existing.email.toLowerCase() !== email.toLowerCase())) {
      throw new Error("An existing account cannot change email or OAuth client. Add it as a separate account.");
    }
    if (!isGoogleClientName(client) ||
        (!existing && ![...kCompanyGoogleClients, "personal"].includes(client))) {
      throw new Error("Invalid Google OAuth client");
    }
    const matching = listGoogleAccounts(state).find(
      (entry) => entry.client === client && entry.email.toLowerCase() === email.toLowerCase(),
    );
    const current = existing || matching;
    return upsertGoogleAccount({
      state,
      maxAccounts: kMaxGoogleAccounts,
      account: {
        ...current,
        id: current?.id || createGoogleAccountId(),
        email: current?.email || email,
        client,
        personal: current?.personal ?? client === "personal",
        services: current?.services || body.services || kDefaultGoogleScopes,
      },
    });
  };

  const credentialConflict = ({ state, client, res, reason }) => {
    const affectedAccounts = listGoogleAccounts(state)
      .filter((account) => account.client === client)
      .map(({ id, email }) => ({ id, email }));
    const warning = affectedAccounts.length
      ? ` Replacing that client can break access for: ${affectedAccounts.map(({ email }) => email).join(", ")}.`
      : "";
    return res.status(409).json({
      ok: false,
      error: `${reason} No credentials or tokens were replaced.${warning}`,
      affectedAccounts,
    });
  };

  const accountAuthStatus = ({ account, authenticatedAccounts, checkedClients }) => {
    const hasCredentials = fs.existsSync(gogClientCredentialsPath(account.client));
    const checked = checkedClients.has(account.client);
    const authenticated = hasCredentials && (checked
      ? accountIsAuthenticated({ account, authenticatedAccounts })
      : Boolean(account.authenticated));
    const warning = !hasCredentials
      ? "OAuth credentials are missing for this account’s client."
      : checked && account.authenticated && !authenticated
        ? "Stored authorization no longer verifies for this OAuth client. Confirm the company and sign in again."
        : "";
    return { hasCredentials, authenticated, warning };
  };

  app.get("/api/google/accounts", async (req, res) => {
    const state = readState();
    const auth = await listAuthenticatedAccounts(state);
    const accounts = listGoogleAccounts(state).map((account) => {
      const activeScopes = account.services || [];
      const services = uniqueServiceLabels(activeScopes).join(", ");
      return {
        ...account,
        services,
        activeScopes,
        ...accountAuthStatus({ account, ...auth }),
      };
    });
    res.json({
      ok: true,
      companyClients: kCompanyGoogleClients.map((client) => ({
        client,
        hasCredentials: fs.existsSync(gogClientCredentialsPath(client)),
      })),
      hasCompanyCredentials: fs.existsSync(gogClientCredentialsPath(kDefaultGoogleClient)),
      hasPersonalCredentials: fs.existsSync(gogClientCredentialsPath("personal")),
      accounts,
    });
  });

  app.get("/api/google/status", async (req, res) => {
    if (!(await isGatewayRunning())) {
      return res.json({
        hasCredentials: false,
        authenticated: false,
        email: "",
        services: "",
        activeScopes: [],
      });
    }
    const state = readState();
    const selected = getSelectedAccount({
      state,
      accountId: String(req.query.accountId || ""),
      fallbackToFirst: true,
    });
    if (!selected) {
      return res.json({
        hasCredentials: false,
        authenticated: false,
        email: "",
        services: "",
        activeScopes: [],
      });
    }
    const auth = await listAuthenticatedAccounts(state);
    const activeScopes = selected.services || [];
    const services = uniqueServiceLabels(activeScopes).join(", ");
    res.json({
      accountId: selected.id,
      client: selected.client,
      personal: selected.personal,
      ...accountAuthStatus({ account: selected, ...auth }),
      email: selected.email,
      services,
      activeScopes,
    });
  });

  app.get("/api/google/credentials", (req, res) => {
    const state = readState();
    const accountId = String(req.query.accountId || "").trim();
    const requestedClient = String(req.query.client || "").trim();
    const account = accountId ? getGoogleAccountById(state, accountId) : null;
    const client =
      String(account?.client || requestedClient || kDefaultGoogleClient).trim()
      || kDefaultGoogleClient;
    if (!isGoogleClientName(client)) return res.status(400).json({ ok: false, error: "Invalid Google OAuth client" });
    const credentials = readGoogleCredentials(client);
    const hasCredentials = Boolean(credentials.clientId && credentials.clientSecret);
    res.json({
      ok: true,
      client,
      hasCredentials,
      clientId: credentials.clientId || "",
      clientSecret: credentials.clientSecret || "",
    });
  });

  const selectedClient = (body) =>
    String(body.client || (body.personal ? "personal" : kDefaultGoogleClient)).trim();

  app.post("/api/google/credentials", (req, res) => {
    const body = req.body || {};
    const clientId = String(body.clientId || "").trim();
    const clientSecret = String(body.clientSecret || "").trim();
    const email = String(body.email || "").trim();
    const client = selectedClient(body);
    if (!clientId || !clientSecret || !email || !isGoogleClientName(client)) {
      return res.status(400).json({ ok: false, error: "Missing or invalid fields" });
    }
    try {
      const state = readState();
      const credentialsPath = gogClientCredentialsPath(client);
      const saved = readGoogleCredentials(client);
      if (fs.existsSync(credentialsPath) &&
          (saved.clientId !== clientId || saved.clientSecret !== clientSecret)) {
        return credentialConflict({ state, client, res,
          reason: `OAuth client "${client}" already has credentials. Use the saved credentials or arrange a planned rotation.` });
      }
      const otherCompany = kCompanyGoogleClients.find((name) => name !== client);
      if (kCompanyGoogleClients.includes(client) &&
          readGoogleCredentials(otherCompany).clientId === clientId) {
        return credentialConflict({ state, client, res,
          reason: "Human Decode and Full Beaker must use different Google OAuth apps." });
      }
      const { state: nextState, account } = prepareAccount({ state, body, email, client });
      if (!fs.existsSync(credentialsPath)) {
        try {
          createGoogleClientCredentials({
            fs, directory: GOG_CONFIG_DIR, target: credentialsPath, clientId, clientSecret,
            redirectUri: `${getBaseUrl(req)}/auth/google/callback`,
          });
        } catch (err) {
          if (err.code !== "EEXIST") throw err;
          return credentialConflict({ state: readState(), client, res,
            reason: "Credentials were saved by another request. Reload and try again." });
        }
      }
      saveState(nextState);
      syncBootstrapTools(req);
      res.json({ ok: true, accountId: account.id, account });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/google/accounts", (req, res) => {
    const body = req.body || {};
    const email = String(body.email || "").trim();
    const client = selectedClient(body);
    if (!email || !isGoogleClientName(client)) {
      return res.status(400).json({ ok: false, error: "Missing or invalid fields" });
    }
    try {
      const { clientId, clientSecret } = readGoogleCredentials(client);
      if (!clientId || !clientSecret) {
        throw new Error("Credentials missing for selected client. Save credentials first.");
      }
      const { state: nextState, account } = prepareAccount({ state: readState(), body, email, client });
      saveState(nextState);
      syncBootstrapTools(req);
      res.json({ ok: true, accountId: account.id, account });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/google/check", async (req, res) => {
    const state = readState();
    const account = getSelectedAccount({
      state,
      accountId: String(req.query.accountId || ""),
      fallbackToFirst: true,
    });
    if (!account) return res.json({ error: "No Google account configured" });

    const enabledServices = uniqueServiceLabels(account.services || []);
    const results = {};
    for (const svc of enabledServices) {
      const cmd = API_TEST_COMMANDS[svc];
      if (!cmd) continue;
      const clientArg =
        `--client ${quoteShellArg(account.client)} `;
      const result = await gogCmd(
        `${clientArg}${cmd} --account ${quoteShellArg(account.email)}`,
        { quiet: true },
      );
      const stderr = result.stderr || "";
      if (stderr.includes("has not been used") || stderr.includes("is not enabled")) {
        const projectMatch = stderr.match(/project=(\d+)/);
        results[svc] = {
          status: "not_enabled",
          enableUrl: getApiEnableUrl(svc, projectMatch?.[1]),
        };
      } else if (result.ok || stderr.includes("not found") || stderr.includes("Not Found")) {
        results[svc] = { status: "ok", enableUrl: getApiEnableUrl(svc) };
      } else {
        results[svc] = {
          status: "error",
          message: result.stderr?.slice(0, 200),
          enableUrl: getApiEnableUrl(svc),
        };
      }
    }
    res.json({ accountId: account.id, email: account.email, results });
  });

  app.post("/api/google/disconnect", async (req, res) => {
    const accountId = String(req.body?.accountId || "").trim();
    const state = readState();
    const account = getSelectedAccount({ state, accountId, fallbackToFirst: true });
    if (!account) return res.json({ ok: true });
    try {
      const revokeFile = `/tmp/gog-revoke-${Date.now()}.json`;
      const clientArg =
        `--client ${quoteShellArg(account.client)} `;
      const exportResult = await gogCmd(
        `${clientArg}auth tokens export ${quoteShellArg(account.email)} --out ${quoteShellArg(revokeFile)} --overwrite`,
        { quiet: true },
      );
      if (exportResult.ok && fs.existsSync(revokeFile)) {
        try {
          const tokenData = parseJsonSafe(fs.readFileSync(revokeFile, "utf8"), {});
          if (tokenData.refresh_token) {
            await fetch(`https://oauth2.googleapis.com/revoke?token=${tokenData.refresh_token}`, {
              method: "POST",
            });
          }
        } catch {}
      }
      try {
        fs.unlinkSync(revokeFile);
      } catch {}
      await gogCmd(
        `${clientArg}auth remove ${quoteShellArg(account.email)} --force`,
        { quiet: true },
      );
      const { state: nextState } = removeGoogleAccount({
        state,
        accountId: account.id,
      });
      saveState(nextState);
      syncBootstrapTools(req);
      res.json({ ok: true });
    } catch (err) {
      console.error("[alphaclaw] Google disconnect error:", err);
      res.json({ ok: false, error: err.message });
    }
  });

  app.get("/auth/google/start", (req, res) => {
    const state = readState();
    const requestedAccountId = String(req.query.accountId || "").trim();
    const requestedClient = String(req.query.client || "").trim();
    let account = requestedAccountId
      ? getGoogleAccountById(state, requestedAccountId)
      : null;
    if (!account && req.query.email) {
      account = getGoogleAccountByEmailAndClient(
        state,
        String(req.query.email || "").trim(),
        requestedClient || kDefaultGoogleClient,
      );
    }
    const client = account?.client || requestedClient || kDefaultGoogleClient;
    const email = account?.email || String(req.query.email || "").trim();
    const services = (
      req.query.services ||
      (account?.services || kDefaultGoogleScopes).join(",")
    )
      .split(",")
      .map((scope) => String(scope || "").trim())
      .filter(Boolean);
    try {
      if (!isGoogleClientName(client) || (requestedAccountId && !account) ||
          (requestedClient && requestedClient !== client)) {
        throw new Error("Invalid Google account or OAuth client");
      }
      const { clientId } = readGoogleCredentials(client);
      if (!clientId) throw new Error("No client_id found");
      const scopes = [
        ...BASE_SCOPES,
        ...services.map((scope) => SCOPE_MAP[scope]).filter(Boolean),
      ].join(" ");
      const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
      const encodedState = Buffer.from(
        JSON.stringify({
          accountId: account?.id || requestedAccountId || "",
          client,
          email,
          services,
        }),
      ).toString("base64url");
      const authUrl = new URL("https://accounts.google.com/o/oauth2/auth");
      authUrl.searchParams.set("client_id", clientId);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", scopes);
      authUrl.searchParams.set("access_type", "offline");
      authUrl.searchParams.set("prompt", "consent");
      authUrl.searchParams.set("state", encodedState);
      if (email) authUrl.searchParams.set("login_hint", email);
      res.redirect(authUrl.toString());
    } catch (err) {
      console.error("[alphaclaw] Failed to start Google auth:", err);
      res.redirect(`/setup?google=error&message=${encodeURIComponent(err.message)}`);
    }
  });

  app.get("/auth/google/callback", async (req, res) => {
    const { code, error, state } = req.query;
    if (error) return res.redirect(`/setup?google=error&message=${encodeURIComponent(error)}`);
    if (!code) return res.redirect("/setup?google=error&message=no_code");

    try {
      const decodedState = parseJsonSafe(
        Buffer.from(String(state || ""), "base64url").toString(),
        {},
      );
      const accountId = String(decodedState.accountId || "").trim();
      const requestedClient = String(decodedState.client || "").trim();
      const stateData = readState();
      const existingAccount = accountId
        ? getGoogleAccountById(stateData, accountId)
        : getGoogleAccountByEmailAndClient(
            stateData,
            String(decodedState.email || "").trim(),
            requestedClient || kDefaultGoogleClient,
          );
      const client = requestedClient || kDefaultGoogleClient;
      if (!isGoogleClientName(client) || (accountId && !existingAccount) ||
          (existingAccount && existingAccount.client !== client)) {
        throw new Error("Google account or OAuth client changed. Restart authorization.");
      }
      const { clientId, clientSecret } = readGoogleCredentials(client);
      if (!clientId || !clientSecret) {
        throw new Error(`Google credentials missing for client "${client}"`);
      }
      const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok || tokens.error) {
        throw new Error(`Google token error: ${tokens.error_description || tokens.error || "exchange_failed"}`);
      }

      if (!tokens.refresh_token && !existingAccount?.authenticated) {
        throw new Error(
          "No refresh token received. Revoke app access at myaccount.google.com/permissions and retry.",
        );
      }

      const expectedEmail = String(existingAccount?.email || decodedState.email || "").trim();
      if (!tokens.access_token) throw new Error("Google did not return an access token");
      const infoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      const info = await infoRes.json();
      const verifiedEmail = String(info.email || "").trim();
      if (!infoRes.ok || !verifiedEmail || info.verified_email !== true ||
          (expectedEmail && expectedEmail.toLowerCase() !== verifiedEmail.toLowerCase())) {
        throw new Error("Google authorized a different or unverified account. Sign in with the configured email.");
      }
      const email = expectedEmail || verifiedEmail;
      const latestAccount = existingAccount && getGoogleAccountById(readState(), existingAccount.id);
      if (existingAccount && (!latestAccount || latestAccount.client !== client || latestAccount.email !== email)) {
        throw new Error("Google account changed. Restart authorization.");
      }

      if (tokens.refresh_token) {
        const staging = fs.mkdtempSync(path.join(GOG_CONFIG_DIR, ".oauth-"));
        try {
          const tokenFile = path.join(staging, "token.json");
          fs.writeFileSync(tokenFile, JSON.stringify({
            email, client, created_at: new Date().toISOString(), refresh_token: tokens.refresh_token,
          }, null, 2), { mode: 0o600 });
          const result = await gogCmd(
            `--client ${quoteShellArg(client)} auth tokens import ${quoteShellArg(tokenFile)}`,
            { quiet: true },
          );
          if (!result.ok) throw new Error(result.stderr || "Failed to import Google token");
        } finally {
          fs.rmSync(staging, { recursive: true, force: true });
        }
      }

      const requestedServices = Array.isArray(decodedState.services)
        ? decodedState.services
        : [];
      const grantedServices = tokens.scope
        ? tokens.scope
            .split(" ")
            .map((scope) => REVERSE_SCOPE_MAP[scope])
            .filter(Boolean)
        : requestedServices;
      const { state: nextState, account } = upsertGoogleAccount({
        state: readState(),
        maxAccounts: kMaxGoogleAccounts,
        account: {
          ...existingAccount,
          id: existingAccount?.id || accountId || createGoogleAccountId(),
          email,
          personal: Boolean(existingAccount?.personal),
          client,
          services: grantedServices.length ? grantedServices : requestedServices,
          authenticated: true,
        },
      });
      saveState(nextState);
      syncBootstrapTools(req);

      const safeEmail = String(email || "").replace(/'/g, "\\'");
      const safeAccountId = String(account.id || "").replace(/'/g, "\\'");
      res.send(`<!DOCTYPE html><html><body><script>
      window.opener?.postMessage({ google: 'success', accountId: '${safeAccountId}', email: '${safeEmail}' }, '*');
      window.close();
    </script><p>Google connected! You can close this window.</p></body></html>`);
    } catch (err) {
      console.error("[alphaclaw] Google OAuth callback error:", err);
      const safeMessage = String(err.message || "unknown_error").replace(/'/g, "\\'");
      res.send(`<!DOCTYPE html><html><body><script>
      window.opener?.postMessage({ google: 'error', message: '${safeMessage}' }, '*');
      window.close();
    </script><p>Error: ${safeMessage}. You can close this window.</p></body></html>`);
    }
  });
};

module.exports = { registerGoogleRoutes };
