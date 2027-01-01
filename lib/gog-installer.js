const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");

// Published openclaw/gogcli v0.52.0 checksums.txt. Pin independently of the download.
const hashes = {
  darwin_amd64: "18ebcd5e78c206c24374d91f88494a1cabb95bba1ac78ba7ecf6503492704b92",
  darwin_arm64: "ec8ab05d7ff2bb60143c5fd7f451d59a243970d39ccb9bbece64b2c4aeb7c8d3",
  linux_amd64: "17d143efb77a1ef582e71b67b41f1cca815660380f0d3ea8892175654b12c50d",
  linux_arm64: "cfea91532d65990c0d41cf5f89dce197210e5a230dc4f2cbce04a2fba2679b37",
};
const run = (cmd, args) => execFileSync(cmd, args, {
  encoding: "utf8", timeout: 90000, stdio: ["ignore", "pipe", "pipe"],
});
const versionOf = (binary) => {
  try {
    return run(binary, ["--version"]).match(/\b[v]?(\d+\.\d+\.\d+)\b/)?.[1];
  } catch {
    return null;
  }
};
const download = (url, file) => run("curl", [
  "--proto", "=https", "--proto-redir", "=https", "-fsSL", "--retry", "2",
  "--max-time", "60", "-o", file, url,
]);
const step = (stage, fn) => {
  try { return fn(); }
  catch { throw Object.assign(Error(stage), { gogStage: stage }); }
};
function extractGog(archive, dir) {
  const names = run("tar", ["-tzf", archive]).replace(/\n$/, "").split("\n");
  const entries = run("tar", ["-tvzf", archive]).replace(/\n$/, "").split("\n");
  const files = names.filter((name) => name !== "./");
  if (entries.length !== names.length || files.length !== 1 ||
      !["gog", "./gog"].includes(files[0]) ||
      names.some((n, i) => entries[i][0] !== (n === "./" ? "d" : "-"))) {
    throw Error("Invalid gog archive layout");
  }
  run("tar", ["-xzf", archive, "-C", dir, files[0]]);
  return files[0];
}
function ensureGog({
  binary = "/usr/local/bin/gog", version = process.env.GOG_VERSION || "0.52.0",
  checksum = process.env.GOG_SHA256, fetchArchive = download,
} = {}) {
  const installed = versionOf(binary);
  if (installed === version) return { version, changed: false };
  const platform = process.platform + "_" + (process.arch === "x64" ? "amd64" : process.arch);
  const expected = version === "0.52.0" ? hashes[platform] : checksum;
  if (!/^\d+\.\d+\.\d+$/.test(version) || !hashes[platform] || !/^[a-f0-9]{64}$/.test(expected || "")) {
    throw Error("Unsupported gog target or missing checksum");
  }
  if (!process.env.GOG_VERSION && installed &&
      installed.localeCompare(version, "en", { numeric: true }) > 0) {
    return { version: installed, changed: false };
  }
  const dir = fs.mkdtempSync(path.join(path.dirname(binary), ".gog-"));
  try {
    const archive = path.join(dir, "download");
    const candidate = path.join(dir, "gog");
    const asset = "gogcli_" + version + "_" + platform + ".tar.gz";
    step("download", () => fetchArchive("https://github.com/openclaw/gogcli/releases/download/v" + version + "/" + asset, archive));
    if (createHash("sha256").update(fs.readFileSync(archive)).digest("hex") !== expected) {
      throw Error("gog checksum mismatch");
    }
    const member = step("archive layout or extraction", () => extractGog(archive, dir));
    if (!fs.lstatSync(candidate).isFile()) throw Error("Invalid gog archive");
    fs.chmodSync(candidate, 0o755);
    if (versionOf(candidate) !== version) throw Error("gog version mismatch");
    const tar = run("tar", ["--version"]).match(/^(?:tar \(GNU tar\)|bsdtar) [0-9.]+/)?.[0] || "tar";
    console.log("[alphaclaw] " + tar + " extraction exit 0; verified gog " + version);
    if (fs.existsSync(binary)) {
      if (!fs.lstatSync(binary).isFile()) throw Error("Unmanaged gog path");
      const backup = path.join(dir, "backup");
      fs.copyFileSync(binary, backup);
      fs.renameSync(backup, binary + ".previous");
    }
    fs.renameSync(candidate, binary);
    return { version, changed: true, member };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const failureReason = (error) => {
  const reasons = ["download", "archive layout or extraction", "gog checksum mismatch",
    "gog version mismatch", "Invalid gog archive", "Unmanaged gog path",
    "Unsupported gog target or missing checksum"];
  const reason = error?.gogStage || error?.message;
  return reasons.includes(reason) ? reason : "filesystem or executable check";
};
module.exports = { ensureGog, extractGog, failureReason };
