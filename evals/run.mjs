import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  MOCKBIN_DIR,
  RESULTS_DIR,
  WORK_DIR,
  loadConfig,
  loadScenario,
  modelSummary,
  resolveModel,
} from "./lib/config.mjs";
import { runChecks, runJudge } from "./lib/grade.mjs";
import { installSkill, prepareWorkspace, readTracker, skillState } from "./lib/repo.mjs";
import { buildSummaryMarkdown, printConsole } from "./lib/report.mjs";
import { getVersion } from "./lib/runner.mjs";
import {
  parsePositiveInt,
  shellQuote,
  slug,
  splitList,
  writeFile,
} from "./lib/util.mjs";

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }

  const config = loadConfig(args.config ?? undefined);

  if (args.list) {
    printList(config);
    return;
  }

  const modelKeys = args.models.length > 0 ? args.models : [config.defaultModel];
  const scenarioKeys = args.scenarios.length > 0 ? args.scenarios : config.scenarios;
  const judgeKey = args.noJudge ? null : (args.judge ?? config.judgeModel ?? null);

  const models = [];
  for (const key of modelKeys) models.push(await resolveModel(config, key));

  const scenarios = [];
  for (const key of scenarioKeys) scenarios.push(await loadScenario(config, key));

  const judgeModel =
    judgeKey && scenarios.some((scenario) => scenario.judge.length > 0)
      ? await resolveModel(config, judgeKey)
      : null;

  if (args.dryRun) {
    await printDryRun({ models, scenarios, judgeModel, repeat: args.repeat });
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const resultsDir = path.join(RESULTS_DIR, timestamp);
  const workRoot = path.join(WORK_DIR, timestamp);
  // El agente trabaja fuera del repo para que no pueda leer el harness (checks,
  // README, resultados) y sacar de ahí la respuesta esperada. La ruta no lleva
  // el nombre del escenario ni del modelo para no dar pistas.
  const sandboxRoot = path.join(os.tmpdir(), "oc-run", timestamp);
  fs.mkdirSync(resultsDir, { recursive: true });

  const runs = [];
  let sandboxRun = 0;

  for (const model of models) {
    const runnerVersion = await getVersion(model.command, model.adapter.versionArgs);
    for (const scenario of scenarios) {
      for (let runIndex = 1; runIndex <= args.repeat; runIndex += 1) {
        const runDir = path.join(
          workRoot,
          slug(scenario.key),
          slug(model.key),
          `run-${runIndex}`,
        );
        sandboxRun += 1;
        const sandboxDir = path.join(sandboxRoot, `run-${sandboxRun}`);

        const result = await executeRun({
          config,
          model,
          scenario,
          runIndex,
          runDir,
          sandboxDir,
          judgeModel,
          runnerVersion,
        });

        runs.push(result);
        writeFile(
          path.join(
            resultsDir,
            `${slug(scenario.key)}__${slug(model.key)}__run-${runIndex}.json`,
          ),
          JSON.stringify(result, null, 2),
        );
      }
    }
  }

  const meta = {
    timestamp,
    configPath: config.configPath,
    judge: judgeModel?.key ?? null,
    repeat: args.repeat,
    skill: skillState(),
    models: modelSummary(config),
    runs,
  };

  writeFile(path.join(resultsDir, "summary.json"), JSON.stringify(meta, null, 2));
  writeFile(path.join(resultsDir, "summary.md"), buildSummaryMarkdown(meta));

  printConsole(meta);
  console.log(`Resultados: ${resultsDir}`);
  console.log("");

  if (runs.some((run) => !run.passed)) {
    process.exitCode = 1;
  }
}

async function executeRun({
  config,
  model,
  scenario,
  runIndex,
  runDir,
  sandboxDir,
  judgeModel,
  runnerVersion,
}) {
  const workspaceDir = path.join(sandboxDir, "workspace");
  const startedAt = new Date().toISOString();

  try {
    prepareWorkspace(workspaceDir);
    installSkill(workspaceDir, model.adapter.skillsDir);
    const binDir = installMockbin(sandboxDir);

    const prompt = `${model.adapter.skillPrefix}\n\n${scenario.text}`;
    let env = buildBaseEnv({ sandboxDir, binDir, workspaceDir, scenario, model });

    if (model.adapter.prepare) {
      env = await model.adapter.prepare({
        runDir,
        workspaceDir,
        size: model.size,
        env,
        model: model.model,
      });
    }

    const built = model.adapter.build({
      cwd: workspaceDir,
      prompt,
      model: model.model,
      size: model.size,
      sizeMode: model.sizeMode,
      command: model.command,
    });

    const run = await model.adapter.run({
      ...built,
      cwd: workspaceDir,
      env,
      timeoutMs: config.timeoutMinutes * 60_000,
    });

    writeFile(path.join(runDir, "stdout.log"), run.stdout);
    writeFile(path.join(runDir, "stderr.log"), run.stderr);

    const finalOutput = extractFinalOutput(model, run);
    writeFile(path.join(runDir, "final-output.txt"), finalOutput);

    const tracker = readTracker(path.join(sandboxDir, "tracker.jsonl"));
    const spec = tracker.issues[0]?.body ?? "";

    writeFile(path.join(runDir, "spec.md"), spec);

    const ctx = {
      tracker,
      spec,
      run,
      finalOutput,
      runDir,
      env,
    };

    const checks = runChecks(scenario, ctx);
    const passed = checks.every((check) => check.pass);

    let judge = null;
    if (judgeModel) {
      try {
        judge = await runJudge({
          judgeModel,
          scenario,
          ctx,
          timeoutMs: config.timeoutMinutes * 60_000,
        });
      } catch (error) {
        judge = {
          model: judgeModel.key,
          error: `Excepción del juez: ${error.message}`,
          criteria: [],
          run: null,
          paths: {},
        };
      }
    }

    const result = {
      runId: `${slug(scenario.key)}__${slug(model.key)}__run-${runIndex}`,
      timestamp: new Date().toISOString(),
      startedAt,
      scenario: scenario.key,
      runIndex,
      model: {
        key: model.key,
        runner: model.runner,
        model: model.model,
        size: model.size ?? null,
        command: model.command,
      },
      runnerVersion,
      skill: skillState(),
      durationMs: run.durationMs,
      timedOut: run.timedOut,
      exitCode: run.exitCode,
      signal: run.signal ?? null,
      runError: run.error ?? null,
      checks,
      passed,
      judge,
      artifacts: artifactPaths(runDir, sandboxDir),
    };

    writeFile(result.artifacts.result, JSON.stringify(result, null, 2));
    return result;
  } catch (error) {
    const result = {
      runId: `${slug(scenario.key)}__${slug(model.key)}__run-${runIndex}`,
      timestamp: new Date().toISOString(),
      startedAt,
      scenario: scenario.key,
      runIndex,
      model: {
        key: model.key,
        runner: model.runner,
        model: model.model,
        size: model.size ?? null,
        command: model.command,
      },
      runnerVersion,
      skill: skillState(),
      durationMs: 0,
      timedOut: false,
      exitCode: null,
      signal: null,
      runError: error.message,
      checks: [{ id: "run-completed", pass: false, detail: error.message }],
      passed: false,
      judge: null,
      error: error.stack ?? error.message,
      artifacts: artifactPaths(runDir, sandboxDir),
    };

    writeFile(path.join(runDir, "error.log"), result.error);
    writeFile(result.artifacts.result, JSON.stringify(result, null, 2));
    return result;
  }
}

function extractFinalOutput(model, run) {
  if (typeof model.adapter.finalText === "function") {
    return model.adapter.finalText(run) ?? "";
  }
  return run.stdout;
}

function artifactPaths(runDir, sandboxDir) {
  return {
    dir: runDir,
    result: path.join(runDir, "result.json"),
    stdout: path.join(runDir, "stdout.log"),
    stderr: path.join(runDir, "stderr.log"),
    finalOutput: path.join(runDir, "final-output.txt"),
    tracker: path.join(sandboxDir, "tracker.jsonl"),
    spec: path.join(runDir, "spec.md"),
    workspace: path.join(sandboxDir, "workspace"),
  };
}

function installMockbin(sandboxDir) {
  const binDir = path.join(sandboxDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  const destination = path.join(binDir, "gh");
  fs.copyFileSync(path.join(MOCKBIN_DIR, "gh"), destination);
  fs.chmodSync(destination, 0o755);
  return binDir;
}

function buildBaseEnv({ sandboxDir, binDir, workspaceDir }) {
  const pathValue = `${binDir}${path.delimiter}${process.env.PATH ?? ""}`;

  // El agente no necesita las variables EVAL_* del harness; si las ve, puede
  // usarlas para localizar el repo y leer los checks.
  const base = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("EVAL_")) base[key] = value;
  }

  return {
    ...base,
    PATH: pathValue,
    PWD: workspaceDir,
    OLDPWD: workspaceDir,
    TRACKER_FILE: path.join(sandboxDir, "tracker.jsonl"),
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    CI: "1",
    GIT_PAGER: "cat",
    PAGER: "cat",
  };
}

async function printDryRun({ models, scenarios, judgeModel, repeat }) {
  console.log("Dry run: no se ejecuta ningún CLI.");
  console.log("");

  for (const model of models) {
    const version = await getVersion(model.command, model.adapter.versionArgs);
    console.log(
      `${model.key} (runner=${model.runner}, command=${model.command}, version=${version ?? "n/a"})`,
    );

    for (const scenario of scenarios) {
      const built = model.adapter.build({
        cwd: "<run-dir>/workspace",
        prompt: "<scenario-prompt>",
        model: model.model,
        size: model.size,
        sizeMode: model.sizeMode,
        command: model.command,
      });

      console.log(`  scenario: ${scenario.key}`);
      console.log(`    ${[built.command, ...built.args].map(shellQuote).join(" ")}`);
      console.log(`    skills: ${model.adapter.skillsDir}`);
    }
  }

  console.log("");
  console.log(`judge: ${judgeModel?.key ?? "off"}`);
  console.log(`repeat: ${repeat}`);
}

function printList(config) {
  console.log("Models:");
  for (const model of modelSummary(config)) {
    console.log(
      `  ${model.key}  runner=${model.runner} model=${model.model} size=${model.size ?? "-"}`,
    );
  }

  console.log("");
  console.log("Scenarios:");
  for (const scenario of config.scenarios) {
    console.log(`  ${scenario}`);
  }

  console.log("");
  console.log(`Default model: ${config.defaultModel}`);
  console.log(`Judge: ${config.judgeModel ?? "off"} (solo si el escenario define criterios)`);
}

function printHelp() {
  console.log(`Uso: node evals/run.mjs [opciones]

Opciones:
  --model <a,b>       Alias de modelo(s) de evals/config.json (default: defaultModel)
  --scenario <a,b>    Escenario(s) de evals/scenarios (default: config.scenarios)
  --judge <alias>     Modelo juez (default: config.judgeModel)
  --no-judge          Desactiva el juez (el juez nunca decide PASS/FAIL)
  --repeat <n>        Ejecuta cada combinación n veces (default: 1)
  --dry-run           Muestra el comando que se lanzaría, sin ejecutarlo
  --list              Lista modelos y escenarios
  --config <path>     Fichero de configuración alternativo
  -h, --help          Muestra esta ayuda

Variables de entorno:
  EVAL_OPENCODE_BIN   Ruta al binario de OpenCode
  EVAL_COPILOT_BIN    Ruta al binario de Copilot CLI
  EVAL_CONFIG         Fichero de configuración alternativo

Ejemplos:
  node evals/run.mjs --dry-run
  node evals/run.mjs --model opencode/sonnet-medium
  node evals/run.mjs --model opencode/sonnet-medium,copilot/gpt-high --repeat 3
`);
}

function parseArgs(argv) {
  const args = {
    models: [],
    scenarios: [],
    repeat: 1,
    dryRun: false,
    list: false,
    help: false,
    noJudge: false,
    judge: null,
    config: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const equals = argument.startsWith("--") ? argument.indexOf("=") : -1;
    const flag = equals > 0 ? argument.slice(0, equals) : argument;
    const inline = equals > 0 ? argument.slice(equals + 1) : null;

    const value = () => {
      if (inline != null) return inline;
      index += 1;
      if (index >= argv.length) throw new Error(`Falta el valor de ${flag}`);
      return argv[index];
    };

    switch (flag) {
      case "--model":
        args.models.push(...splitList(value()));
        break;
      case "--scenario":
        args.scenarios.push(...splitList(value()));
        break;
      case "--judge":
        args.judge = value();
        break;
      case "--no-judge":
        args.noJudge = true;
        break;
      case "--repeat":
        args.repeat = parsePositiveInt(value(), "--repeat");
        break;
      case "--dry-run":
        args.dryRun = true;
        break;
      case "--list":
        args.list = true;
        break;
      case "--config":
        args.config = value();
        break;
      case "-h":
      case "--help":
        args.help = true;
        break;
      default:
        throw new Error(`Opción desconocida: ${argument}`);
    }
  }

  return args;
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
