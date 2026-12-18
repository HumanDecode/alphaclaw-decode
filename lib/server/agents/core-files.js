const fs = require("node:fs");
const path = require("node:path");
const { resolveAgentWorkspacePath } = require("./shared");

const names = new Set(["IDENTITY.md", "SOUL.md", "AGENTS.md", "MEMORY.md"]);
const restricted = { status: 403, error: "Restricted file" };

function readCoreFile(root, agents, id, name) {
  if (!names.has(name)) return restricted;
  const agent = agents.find((item) => item.id === id);
  if (!agent) return restricted;
  const workspace = (item) => {
    const configured = item.workspace || resolveAgentWorkspacePath({
      OPENCLAW_DIR: root, agentId: item.id,
    });
    const prefix = "~/.openclaw/";
    return configured.startsWith(prefix)
      ? path.resolve(root, configured.slice(prefix.length))
      : path.resolve(configured);
  };
  const dir = workspace(agent);
  if (path.dirname(dir) !== path.resolve(root) ||
      agents.some((other) => other !== agent && workspace(other) === dir)) return restricted;
  let fd;
  try {
    if (!fs.lstatSync(dir).isDirectory()) return restricted;
    fd = fs.openSync(path.join(dir, name), fs.constants.O_RDONLY |
      fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) return restricted;
    if (stat.size > 512 * 1024) return { status: 413, error: "File too large to preview" };
    return { status: 200, content: fs.readFileSync(fd, "utf8") };
  } catch (error) {
    return error.code === "ENOENT" ? { status: 404, error: "File not found" } : restricted;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { readCoreFile };
