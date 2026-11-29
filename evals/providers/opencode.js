const fs = require("node:fs");
const path = require("node:path");

const {
  buildEnv,
  createWorkspace,
  resolveFromEvals,
  runCommand,
} = require("./process");

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

// Permite `command: ./bin/opencode` en los configs: un comando con `/` se
// resuelve relativo a `evals/`; un nombre simple se busca en el PATH.
function resolveCommand(command) {
  if (!command) return "opencode";
  if (path.isAbsolute(command)) return command;
  if (command.includes("/")) return path.resolve(__dirname, "..", command);
  return command;
}

// Extrae solo el texto del último mensaje del asistente. El stream JSON
// incluye también la salida de las tools (por ejemplo, el texto completo de la
// skill), que no debe contar para los checks de contenido.
function extractFinalText(stdout) {
  const messages = [];
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;

    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }

    if (event?.type !== "text" || typeof event.part?.text !== "string") {
      continue;
    }

    const messageID = event.part.messageID ?? null;
    const last = messages[messages.length - 1];
    if (last && messageID && last.messageID === messageID) {
      last.text.push(event.part.text);
    } else {
      messages.push({ messageID, text: [event.part.text] });
    }
  }

  return messages[messages.length - 1]?.text.join("") ?? "";
}

// Normaliza las llamadas a la tool `skill` al formato que espera la assertion
// `skill-used` de Promptfoo: metadata.skillCalls = [{ name, path?, is_error? }].
function extractSkillCalls(stdout) {
  const calls = [];

  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;

    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }

    const part = event?.part;
    if (event?.type !== "tool_use" || part?.type !== "tool" || part.tool !== "skill") {
      continue;
    }

    const input = part.state?.input ?? {};
    const name =
      typeof input.name === "string"
        ? input.name
        : typeof input.id === "string"
          ? input.id
          : "";

    if (!name) continue;

    const stateMetadata = part.state?.metadata ?? {};
    const directory =
      stateMetadata.dir ||
      stateMetadata.metadata?.directory ||
      stateMetadata.directory ||
      "";

    const call = { name, source: "opencode" };
    if (directory) call.path = path.join(directory, "SKILL.md");
    if (part.state?.status === "error") call.is_error = true;
    calls.push(call);
  }

  return calls;
}

class OpenCodeProvider {
  constructor(options = {}) {
    this.config = options.config || {};
    this.providerId =
      this.config.id || `opencode/${this.config.model || "default"}`;
  }

  id() {
    return this.providerId;
  }

  async callApi(prompt) {
    const config = this.config;
    const model = config.model;

    if (!model) {
      return { error: "opencode provider: falta config.model" };
    }

    let sourceDir;
    try {
      sourceDir = resolveFromEvals(config.working_dir);
    } catch (error) {
      return { error: `opencode provider: ${error.message}` };
    }

    const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS;
    const command = resolveCommand(config.command);
    const size = config.size;
    const sizeMode = config.sizeMode || "suffix";
    const effectiveModel =
      size && sizeMode === "suffix" ? `${model}#${size}` : model;

    const args = [
      "run",
      "--standalone",
      "--format",
      "json",
      "--auto",
      "--model",
      effectiveModel,
    ];

    if (size && sizeMode === "flag") {
      args.push("--variant", size);
    }

    args.push(prompt);

    let workspace;
    try {
      workspace = createWorkspace(sourceDir, "pf-opencode-");
    } catch (error) {
      return { error: `opencode provider: ${error.message}` };
    }

    try {
      const result = await runCommand(command, args, {
        cwd: workspace,
        env: buildEnv(config.env),
        timeoutMs,
      });

      const skillCalls = extractSkillCalls(result.stdout);
      const metadata = {
        command,
        model: effectiveModel,
        size: size ?? null,
        exitCode: result.code ?? null,
        signal: result.signal ?? null,
        durationMs: result.durationMs,
        timedOut: result.timedOut,
        skillCalls,
        stdout: result.stdout,
        stderr: result.stderr,
      };

      if (result.error) {
        return { error: result.error, metadata };
      }

      if (result.timedOut) {
        return {
          error: `opencode agotó el timeout de ${timeoutMs} ms`,
          metadata,
        };
      }

      if (result.code !== 0) {
        const tail = result.stderr.slice(-2000);
        return {
          error: `opencode terminó con código ${result.code}${tail ? `: ${tail}` : ""}`,
          metadata,
        };
      }

      const output = extractFinalText(result.stdout) || result.stdout;
      return { output, metadata };
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  }
}

module.exports = OpenCodeProvider;
module.exports.extractFinalText = extractFinalText;
module.exports.extractSkillCalls = extractSkillCalls;
