const path = require("path");
const { kDefaultGoogleClient } = require("./google-state");

const kFullBeakerGoogleClient = "fullbeaker";
const kCompanyGoogleClients = [kDefaultGoogleClient, kFullBeakerGoogleClient];
const isGoogleClientName = (name) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name);

// gog uses this same config directory and accepts the web credentials format.
// Publish a complete, private file without ever replacing an existing one.
const createGoogleClientCredentials = ({ fs, directory, target, clientId, clientSecret, redirectUri }) => {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const staging = fs.mkdtempSync(path.join(directory, ".credentials-"));
  try {
    const file = path.join(staging, "client.json");
    fs.writeFileSync(file, JSON.stringify({
      web: {
        client_id: clientId,
        client_secret: clientSecret,
        auth_uri: "https://accounts.google.com/o/oauth2/auth",
        token_uri: "https://oauth2.googleapis.com/token",
        redirect_uris: [redirectUri],
      },
    }, null, 2), { mode: 0o600 });
    fs.linkSync(file, target);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
};

module.exports = { kCompanyGoogleClients, isGoogleClientName, createGoogleClientCredentials };
