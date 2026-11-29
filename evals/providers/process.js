const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MAX_LOG_CHARS = 1_000_000;

function truncate(text) {
  if (typeof text !== "string") return "";
  if (text.length <= MAX_LOG_CHARS) return text;
  return `${text.slice(0, MAX_LOG_CHARS)}\n… [truncated ${text.length - MAX_LOG_CHARS} chars]`;
}

function appendLog(current, chunk) {
  if (current.length >= MAX_LOG_CHARS) return current;
  const remaining = MAX_LOG_CHARS - current.length;
  return current + chunk.toString().slice(0, remaining);
}

function buildEnv(extra = {}) {
  // El agente no necesita las variables EVAL_* del harness; si las ve, puede
  // usarlas para localizar el repo y leer los checks.
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("EVAL_")) env[key] = value;
  }

  return {
    ...env,
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    CI: "1",
    GIT_PAGER: "cat",
    PAGER: "cat",
    ...extra,
  };
}

function runCommand(command, args, { cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timer = null;

    const child = spawn(command, args, {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({
        ...result,
        durationMs: Date.now() - startedAt,
        timedOut,
        stdout: truncate(stdout),
        stderr: truncate(stderr),
      });
    };

    const kill = () => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // El proceso ya ha terminado.
        }
      }
    };

    timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout = appendLog(stdout, chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr = appendLog(stderr, chunk);
    });

    child.on("error", (error) => {
      finish({ error: `No se pudo ejecutar ${command}: ${error.message}` });
    });

    child.on("close", (code, signal) => {
      finish({ code, signal });
    });
  });
}

function copyDirContents(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source)) {
    fs.cpSync(path.join(source, entry), path.join(destination, entry), {
      recursive: true,
    });
  }
}

// Los configs viven en `evals/`; `working_dir` se interpreta relativo a esa
// carpeta. Si es absoluto, se usa tal cual.
function resolveFromEvals(value) {
  if (!value) throw new Error("falta config.working_dir");
  if (path.isAbsolute(value)) return value;
  return path.resolve(__dirname, "..", value);
}

function createWorkspace(sourceDir, prefix) {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`no existe working_dir ${sourceDir}`);
  }
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  copyDirContents(sourceDir, workspace);
  return workspace;
}

module.exports = {
  buildEnv,
  copyDirContents,
  createWorkspace,
  resolveFromEvals,
  runCommand,
  truncate,
};
