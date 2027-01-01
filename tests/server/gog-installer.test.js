const fs = require("node:fs");
const { ensureGog } = require("../../lib/gog-installer");
const { execFileSync } = require("node:child_process");

describe("managed gog replacement", () => {
  it("fails closed, preserves rollback and skips repeat installs", () => {
    const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "gog-"));
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    const binary = dir + "/gog";
    const put = (v) => fs.writeFileSync(binary, "#!/bin/sh\necho v" + v + "\n", { mode: 0o755 });
    put("0.52.1");
    execFileSync("tar", ["-czf", dir + "/test.gz", "-C", dir, "gog"]);
    put("0.11.0");
    const data = fs.readFileSync(dir + "/test.gz");
    const checksum = require("node:crypto").createHash("sha256").update(data).digest("hex");
    const fetchArchive = vi.fn((url, file) => fs.writeFileSync(file, data));
    const opts = { binary, version: "0.52.1", checksum, fetchArchive };
    expect(() => ensureGog({ ...opts, checksum: "0".repeat(64) })).toThrow(/checksum/);
    expect(fs.readFileSync(binary, "utf8")).toContain("0.11.0");
    expect(() => ensureGog({ ...opts, version: "0.53.0" })).toThrow(/version/);
    expect(ensureGog(opts).changed).toBe(true);
    expect(fs.readFileSync(binary + ".previous", "utf8")).toContain("0.11.0");
    expect(ensureGog(opts).changed).toBe(false);
    expect(fetchArchive).toHaveBeenCalledTimes(3);
  });
});

it("extracts the release ./gog layout but rejects extra files and symlinks", () => {
  const { extractGog, failureReason } = require("../../lib/gog-installer");
  const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "archive-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packed = dir + "/archive.tgz";
  const pack = () => execFileSync("tar", ["-czf", packed, "-C", dir + "/src", "."]);
  fs.mkdirSync(dir + "/src");
  fs.writeFileSync(dir + "/src/gog", "example");
  pack();
  expect(extractGog(packed, dir)).toBe("./gog");
  expect(fs.readFileSync(dir + "/gog", "utf8")).toBe("example");
  fs.writeFileSync(dir + "/src/extra", "extra");
  pack();
  expect(() => extractGog(packed, dir)).toThrow(/layout/);
  fs.unlinkSync(dir + "/src/extra");
  fs.unlinkSync(dir + "/src/gog");
  fs.symlinkSync("/nonexistent", dir + "/src/gog");
  pack();
  expect(() => extractGog(packed, dir)).toThrow(/layout/);
  expect(failureReason(Error("private string"))).not.toContain("private");
});
