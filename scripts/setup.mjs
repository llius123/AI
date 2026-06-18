#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const REQUIRED_NODE_MAJOR = 20;
const REQUIRED_SKILL = "jarvisus-orchestrator";

function info(message) {
  console.log(`ℹ️  ${message}`);
}

function success(message) {
  console.log(`✅ ${message}`);
}

function fail(message, details = "") {
  console.error(`❌ ${message}`);
  if (details) {
    console.error(details.trim());
  }
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT_DIR,
    encoding: "utf-8",
    stdio: "pipe",
    ...options,
  });

  return {
    code: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

function runOrFail(label, command, args, options = {}) {
  info(label);
  const result = run(command, args, options);

  if (result.error) {
    fail(`${label} (no se pudo ejecutar '${command}')`, String(result.error));
  }

  if (result.code !== 0) {
    fail(
      `${label} (falló con código ${result.code})`,
      `${result.stdout}\n${result.stderr}`,
    );
  }

  success(label);
  return result;
}

function ensureCommandAvailable(command) {
  const probe = run(command, ["--version"]);
  if (probe.error || probe.code !== 0) {
    fail(
      `No se encontró '${command}' en PATH.`,
      "Instálalo y vuelve a ejecutar: npm run setup",
    );
  }
}

function ensureNodeVersion() {
  const rawVersion = process.versions.node;
  const major = Number(rawVersion.split(".")[0]);

  if (!Number.isFinite(major) || major < REQUIRED_NODE_MAJOR) {
    fail(
      `Node ${rawVersion} no es compatible.`,
      `Se requiere Node >= ${REQUIRED_NODE_MAJOR}.`,
    );
  }

  success(`Node ${rawVersion} OK (>= ${REQUIRED_NODE_MAJOR})`);
}

function ensureJarvisusSkills() {
  const skillsDir = path.join(ROOT_DIR, ".agents", "jarvisus");
  const requiredSkillPath = path.join(skillsDir, REQUIRED_SKILL, "SKILL.md");

  if (!fs.existsSync(requiredSkillPath)) {
    fail(
      `Falta la skill requerida '${REQUIRED_SKILL}'.`,
      `Esperada en: ${requiredSkillPath}`,
    );
  }

  const installedSkills = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) =>
      fs.existsSync(path.join(skillsDir, entry.name, "SKILL.md")),
    )
    .map((entry) => entry.name)
    .sort();

  if (!installedSkills.includes(REQUIRED_SKILL)) {
    fail(`No se encontró la skill '${REQUIRED_SKILL}' en ${skillsDir}.`);
  }

  success(`Skills de Jarvisus listas (${installedSkills.length} detectadas).`);
}

function main() {
  console.log("🚀 Setup inicial del proyecto MCP\n");

  info("Verificando prerequisitos del sistema");
  ensureNodeVersion();
  ensureCommandAvailable("npm");
  ensureCommandAvailable("npx");
  ensureCommandAvailable("git");
  success("Prerrequisitos del sistema OK");

  runOrFail("Instalando dependencias del proyecto", "npm", [
    "install",
    "--no-audit",
  ]);

  ensureJarvisusSkills();

  console.log("\n🎉 Setup completado. El repositorio está listo para usarse.");
}

main();
