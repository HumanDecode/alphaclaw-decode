const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readCoreFile } = require("../../lib/server/agents/core-files");
const agents = [{ id: "main" }, { id: "two" }];
let root;
const read = (name, id = "main") => readCoreFile(root, agents, id, name);
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "core-view-"));
  for (const folder of ["workspace", "workspace-two"]) {
    fs.mkdirSync(path.join(root, folder));
    fs.writeFileSync(path.join(root, folder, "IDENTITY.md"), folder);
  }
});
afterEach(() => fs.rmSync(root, { recursive: true }));
it("selects the correct agent and distinguishes missing files", () => {
  expect(read("IDENTITY.md").content).toBe("workspace");
  expect(read("IDENTITY.md", "two").content).toBe("workspace-two");
  expect(read("SOUL.md").status).toBe(404);
});
it("limits names and agent IDs", () => {
  expect(read("../workspace-two/IDENTITY.md").status).toBe(403);
  expect(read("USER.md").status).toBe(403);
  expect(read("IDENTITY.md", "unknown").status).toBe(403);
});
it("refuses links and ambiguous roots", () => {
  const source = path.join(root, "workspace-two", "IDENTITY.md");
  fs.symlinkSync(source, path.join(root, "workspace", "MEMORY.md"));
  fs.linkSync(source, path.join(root, "workspace", "AGENTS.md"));
  expect(read("MEMORY.md").status).toBe(403);
  expect(read("AGENTS.md").status).toBe(403);
  expect(readCoreFile(root, [...agents, { id: "copy", workspace: path.join(root, "workspace") }],
    "main", "IDENTITY.md").status).toBe(403);
});
it("resolves portable workspace paths inside the managed root only", () => {
  const get = (workspace) => readCoreFile(root, [{ id: "two", workspace }], "two", "IDENTITY.md");
  expect(get("~/.openclaw/workspace-two").content).toBe("workspace-two");
  expect(get("~/.openclaw/../other").status).toBe(403);
});
