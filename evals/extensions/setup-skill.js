const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "..", "skills", "engineering", "to-spec");
const AGENTS = path.join(ROOT, "fixtures", "to-spec", ".agents");
const DEST = path.join(AGENTS, "skills", "to-spec");

module.exports = async function extensionHook(hookName) {
  if (hookName === "beforeAll") {
    fs.rmSync(AGENTS, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(DEST), { recursive: true });
    fs.cpSync(SRC, DEST, { recursive: true });
  }

  if (hookName === "afterAll") {
    fs.rmSync(AGENTS, { recursive: true, force: true });
  }
};
