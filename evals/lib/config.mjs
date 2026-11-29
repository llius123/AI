import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const EVALS_DIR = path.resolve(__dirname, "..");
export const REPO_ROOT = path.resolve(EVALS_DIR, "..");
export const SKILL_DIR = path.join(REPO_ROOT, "skills", "engineering", "to-spec");
const SCENARIOS_DIR = path.join(EVALS_DIR, "scenarios");
export const RESULTS_DIR = path.join(EVALS_DIR, "results");
export const WORK_DIR = path.join(EVALS_DIR, ".work");
export const MOCKBIN_DIR = path.join(EVALS_DIR, "lib", "mockbin");

const SIZES = new Set(["low", "medium", "high"]);
const SIZE_MODES = new Set(["suffix", "flag", "none"]);

function binEnvName(runner) {
  return `EVAL_${String(runner).toUpperCase().replace(/[^A-Z0-9]/g, "_")}_BIN`;
}

export function loadConfig(configPath = process.env.EVAL_CONFIG || path.join(EVALS_DIR, "config.json")) {
  if (!fs.existsSync(configPath)) {
    throw new Error(`No existe el fichero de configuración: ${configPath}`);
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    throw new Error(`config.json no es JSON válido: ${error.message}`);
  }

  const errors = [];
  const models = raw.models;

  if (!models || typeof models !== "object" || Array.isArray(models) || Object.keys(models).length === 0) {
    errors.push("`models` debe ser un objeto con al menos una entrada");
  } else {
    for (const [key, entry] of Object.entries(models)) {
      if (!entry || typeof entry !== "object") {
        errors.push(`models.${key} debe ser un objeto`);
        continue;
      }
      if (typeof entry.runner !== "string" || !entry.runner) {
        errors.push(`models.${key}.runner es obligatorio`);
      } else if (!fs.existsSync(path.join(EVALS_DIR, "runners", `${entry.runner}.mjs`))) {
        errors.push(`models.${key}.runner no tiene adaptador: runners/${entry.runner}.mjs`);
      }
      if (typeof entry.model !== "string" || !entry.model) {
        errors.push(`models.${key}.model es obligatorio`);
      }
      if (entry.size != null && !SIZES.has(entry.size)) {
        errors.push(`models.${key}.size debe ser low, medium o high`);
      }
      if (entry.sizeMode != null && !SIZE_MODES.has(entry.sizeMode)) {
        errors.push(`models.${key}.sizeMode debe ser suffix, flag o none`);
      }
      if (entry.command != null && typeof entry.command !== "string") {
        errors.push(`models.${key}.command debe ser un string`);
      }
    }
  }

  if (typeof raw.defaultModel !== "string" || !raw.defaultModel) {
    errors.push("`defaultModel` es obligatorio");
  } else if (models?.[raw.defaultModel] == null) {
    errors.push(`defaultModel apunta a un modelo inexistente: ${raw.defaultModel}`);
  }

  if (raw.judgeModel != null && models?.[raw.judgeModel] == null) {
    errors.push(`judgeModel apunta a un modelo inexistente: ${raw.judgeModel}`);
  }

  if (!Array.isArray(raw.scenarios) || raw.scenarios.length === 0) {
    errors.push("`scenarios` debe ser un array con al menos un escenario");
  } else {
    for (const scenario of raw.scenarios) {
      if (typeof scenario !== "string" || !scenario) {
        errors.push("Cada entrada de `scenarios` debe ser un string no vacío");
        continue;
      }
      const dir = path.join(SCENARIOS_DIR, scenario);
      if (!fs.existsSync(path.join(dir, "scenario.md"))) {
        errors.push(`El escenario ${scenario} no tiene scenario.md`);
      }
      if (!fs.existsSync(path.join(dir, "eval.mjs"))) {
        errors.push(`El escenario ${scenario} no tiene eval.mjs`);
      }
    }
  }

  if (raw.timeoutMinutes != null && (typeof raw.timeoutMinutes !== "number" || raw.timeoutMinutes <= 0)) {
    errors.push("`timeoutMinutes` debe ser un número mayor que 0");
  }

  if (errors.length > 0) {
    throw new Error(`Configuración inválida:\n- ${errors.join("\n- ")}`);
  }

  return {
    ...raw,
    configPath,
    timeoutMinutes: raw.timeoutMinutes ?? 10,
  };
}

export async function resolveModel(config, key) {
  const entry = config.models[key];
  if (!entry) {
    throw new Error(
      `Modelo desconocido: ${key}. Disponibles: ${Object.keys(config.models).join(", ")}`,
    );
  }

  const runnerPath = path.join(EVALS_DIR, "runners", `${entry.runner}.mjs`);
  const adapter = (await import(pathToFileURL(runnerPath).href)).default;
  const command = entry.command || process.env[binEnvName(entry.runner)] || adapter.defaultCommand;

  if (!command) {
    throw new Error(`No hay comando para el runner ${entry.runner}`);
  }

  return {
    key,
    ...entry,
    adapter,
    command,
  };
}

export async function loadScenario(config, key) {
  const dir = path.join(SCENARIOS_DIR, key);
  const scenarioPath = path.join(dir, "scenario.md");
  const evalPath = path.join(dir, "eval.mjs");

  if (!fs.existsSync(scenarioPath) || !fs.existsSync(evalPath)) {
    throw new Error(`Escenario no encontrado o incompleto: ${key}`);
  }

  const mod = await import(pathToFileURL(evalPath).href);

  if (typeof mod.checks !== "function") {
    throw new Error(`El escenario ${key} debe exportar una función checks(ctx)`);
  }

  const judge = Array.isArray(mod.judge) ? mod.judge : [];

  for (const [index, criterion] of judge.entries()) {
    if (!criterion || typeof criterion.id !== "string" || typeof criterion.question !== "string") {
      throw new Error(`El criterio ${index + 1} de ${key} debe tener id y question`);
    }
  }

  return {
    key,
    text: fs.readFileSync(scenarioPath, "utf8"),
    checks: mod.checks,
    judge,
  };
}

export function modelSummary(config) {
  return Object.entries(config.models).map(([key, entry]) => ({
    key,
    runner: entry.runner,
    model: entry.model,
    size: entry.size ?? null,
  }));
}
