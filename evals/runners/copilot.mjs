import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { spawnCapture } from "../lib/runner.mjs";

export default {
  name: "copilot",
  defaultCommand: "copilot",
  versionArgs: ["version"],
  skillsDir: ".agents/skills",
  skillPrefix: "Usa la skill /to-spec.",

  build({ prompt, model, command }) {
    const args = [
      "-p",
      prompt,
      "--allow-all-tools",
      "--no-ask-user",
      "--trust-folder",
      "--no-auto-update",
      "-s",
      "--model",
      model,
    ];

    return { command, args };
  },

  prepare({ runDir, size, env }) {
    if (!size) return env;

    const home = path.join(runDir, "copilot-home");
    fs.mkdirSync(home, { recursive: true });

    let settings = {};
    const sourceHome = process.env.COPILOT_HOME || path.join(os.homedir(), ".copilot");
    const sourceSettings = path.join(sourceHome, "settings.json");

    if (fs.existsSync(sourceSettings)) {
      try {
        settings = JSON.parse(fs.readFileSync(sourceSettings, "utf8"));
      } catch {
        settings = {};
      }
    }

    settings.effortLevel = size;
    fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify(settings, null, 2));

    return { ...env, COPILOT_HOME: home };
  },

  run({ command, args, cwd, env, timeoutMs }) {
    return spawnCapture({ command, args, cwd, env, timeoutMs });
  },
};
