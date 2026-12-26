// Instance-ownership guard for Provider accounts (incident 2026-12-25, Kevin Telegram 834).
//
// On 2026-12-25 the runtime module was executed from a source checkout on a host whose
// installed AlphaClaw (0.10.1) did not have the accounts feature. Its default paths
// (/data, /data/.openclaw) belonged to that instance, so it pinned the instance's agents to
// the no-company model and wrote block orders into their auth stores.
//
// Rule: no code in this feature may write OpenClaw state unless
//   1. the instance is configured for the feature: the AlphaClaw server of an
//      accounts-capable build declared it at startup (instance marker on the data volume), and
//   2. the caller IS that server process (same pid) running this same package, and
//   3. the target data and OpenClaw directories are the ones that server declared.
// Any other process (a checkout script, a test, a CLI one-off, an older build's host) is
// refused before the first read-modify-write. There are no default paths.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const kMarker = ".provider-accounts-instance.json";
const kFeature = "provider-accounts";
const kPackageRoot = path.resolve(__dirname, "..", "..");

const real = (p) => {
  if (typeof p !== "string" || !path.isAbsolute(p)) throw new InstanceGuardError("path must be absolute");
  return fs.realpathSync(p);
};

class InstanceGuardError extends Error {
  constructor(msg) {
    super("provider accounts refused: " + msg);
    this.name = "InstanceGuardError";
    this.code = "PROVIDER_ACCOUNTS_INSTANCE_GUARD";
  }
}

// Called once by the AlphaClaw server (lib/server.js) of a build that ships the feature.
// bin/alphaclaw.js sets ALPHACLAW_INSTANCE_SERVER=<pid> before it loads the server.
const declareInstance = ({ dataDir, openclawDir, env = process.env, pid = process.pid, packageRoot = kPackageRoot }) => {
  if (String(env.ALPHACLAW_INSTANCE_SERVER || "") !== String(pid)) throw new InstanceGuardError("only the AlphaClaw server process may declare the instance");
  const rec = { schema: 1, feature: kFeature, pid, packageRoot: real(packageRoot), dataDir: real(dataDir), openclawDir: real(openclawDir), declaredAt: Date.now() };
  if (!fs.existsSync(path.join(rec.openclawDir, "openclaw.json"))) throw new InstanceGuardError("openclaw.json not found in declared OpenClaw dir");
  const file = path.join(rec.dataDir, kMarker);
  const tmp = file + "." + crypto.randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(rec), { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return rec;
};

// Throws unless the caller is the declared server process for exactly these paths.
const assertInstanceOwner = ({ dataDir, openclawDir, pid = process.pid, packageRoot = kPackageRoot }) => {
  if (!dataDir || !openclawDir) throw new InstanceGuardError("explicit dataDir and openclawDir are required");
  const d = real(dataDir);
  let m;
  try {
    m = JSON.parse(fs.readFileSync(path.join(d, kMarker), "utf8"));
  } catch (e) {
    throw new InstanceGuardError(e.code === "ENOENT" ? "this instance is not configured for provider accounts (no instance marker)" : "unreadable instance marker");
  }
  if (!m || m.schema !== 1 || m.feature !== kFeature) throw new InstanceGuardError("instance marker mismatch");
  if (m.pid !== pid) throw new InstanceGuardError("caller is not the instance's AlphaClaw server process");
  if (m.packageRoot !== real(packageRoot)) throw new InstanceGuardError("caller is not the package the instance runs");
  if (m.dataDir !== d) throw new InstanceGuardError("data dir does not belong to the instance");
  if (m.openclawDir !== real(openclawDir)) throw new InstanceGuardError("OpenClaw dir does not belong to the instance");
  return m;
};

module.exports = { declareInstance, assertInstanceOwner, InstanceGuardError, kMarker, kPackageRoot };
