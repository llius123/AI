const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  buildEnv,
  createWorkspace,
  resolveFromEvals,
  runCommand,
} = require("./process");

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

function prepareCopilotHome(size) {
  if (!size) return null;

  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pf-copilot-home-"));
  const sourceHome = process.env.COPILOT_HOME || path.join(os.homedir(), ".copilot");
  const sourceSettings = path.join(sourceHome, "settings.json");

  let settings = {};
  if (fs.existsSync(sourceSettings)) {
    try {
      settings = JSON.parse(fs.readFileSync(sourceSettings, "utf8"));
    } catch {
      settings = {};
    }
  }

  settings.effortLevel = size;
  fs.writeFileSync(
    path.join(home, "settings.json"),
    JSON.stringify(settings, null, 2),
  );

  return home;
}

class CopilotProvider {
  constructor(options = {}) {
    this.config = options.config || {};
    this.providerId =
      this.config.id || `copilot/${this.config.model || "default"}`;
  }

  id() {
    return this.providerId;
  }

  async callApi(prompt) {
    const config = this.config;
    const command = config.command || "copilot";
    const model = config.model;

    let sourceDir;
    try {
      sourceDir = resolveFromEvals(config.working_dir);
    } catch (error) {
      return { error: `copilot provider: ${error.message}` };
    }

    const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS;
    const copilotHome = prepareCopilotHome(config.size);

    let workspace;
    try {
      workspace = createWorkspace(sourceDir, "pf-copilot-");
    } catch (error) {
      if (copilotHome) fs.rmSync(copilotHome, { recursive: true, force: true });
      return { error: `copilot provider: ${error.message}` };
    }

    try {
      const args = [
        "-p",
        prompt,
        "--allow-all-tools",
        "--no-ask-user",
        "--trust-folder",
        "--no-auto-update",
        "-s",
      ];
      // Sin `model`, Copilot usa el modelo configurado por defecto.
      if (model) args.push("--model", model);

      const env = buildEnv(copilotHome ? { COPILOT_HOME: copilotHome } : {});

      const result = await runCommand(command, args, {
        cwd: workspace,
        env,
        timeoutMs,
      });

      const metadata = {
        command,
        model: model ?? null,
        size: config.size ?? null,
        exitCode: result.code ?? null,
        signal: result.signal ?? null,
        durationMs: result.durationMs,
        timedOut: result.timedOut,
        stdout: result.stdout,
        stderr: result.stderr,
      };

      if (result.error) {
        return { error: result.error, metadata };
      }

      if (result.timedOut) {
        return {
          error: `copilot agotó el timeout de ${timeoutMs} ms`,
          metadata,
        };
      }

      if (result.code !== 0) {
        const tail = result.stderr.slice(-2000);
        return {
          error: `copilot terminó con código ${result.code}${tail ? `: ${tail}` : ""}`,
          metadata,
        };
      }

      return { output: result.stdout, metadata };
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
      if (copilotHome) {
        fs.rmSync(copilotHome, { recursive: true, force: true });
      }
    }
  }
}

module.exports = CopilotProvider;
