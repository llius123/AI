import fs from "node:fs";
import path from "node:path";

import { truncate, writeFile } from "./util.mjs";

export function runChecks(scenario, ctx) {
  try {
    const checks = scenario.checks(ctx);
    if (!Array.isArray(checks)) {
      return [{ id: "checks-error", pass: false, detail: "checks(ctx) no devolvió un array" }];
    }

    return checks.map((check, index) => {
      if (!check || typeof check.id !== "string") {
        return { id: `check-${index + 1}`, pass: false, detail: "Check sin id" };
      }
      return {
        id: check.id,
        pass: check.pass === true,
        detail: typeof check.detail === "string" ? check.detail : "",
      };
    });
  } catch (error) {
    return [{ id: "checks-error", pass: false, detail: error.message }];
  }
}

export async function runJudge({ judgeModel, scenario, ctx, timeoutMs }) {
  const judgeDir = path.join(ctx.runDir, "judge");
  fs.mkdirSync(judgeDir, { recursive: true });

  const contextPath = path.join(judgeDir, "context.md");
  writeFile(contextPath, buildJudgeContext(scenario, ctx));

  const criteriaText = scenario.judge
    .map((criterion, index) => `${index + 1}. ${criterion.id}: ${criterion.question}`)
    .join("\n");

  const prompt = [
    "Eres un evaluador estricto de specs de producto.",
    "Lee `context.md` y evalúa la spec publicada contra los criterios de abajo.",
    "La conversación previa es contexto; no la trates como una entrevista hecha por el agente.",
    "Responde cada criterio con true o false y una razón breve y concreta.",
    "No inventes información que no esté en la spec o en la conversación.",
    "No modifiques ningún fichero salvo `verdict.json`.",
    "",
    "Criterios:",
    criteriaText || "(sin criterios)",
    "",
    "Escribe exactamente este JSON en `verdict.json` en el directorio actual:",
    '{"criteria":[{"id":"<id>","pass":true,"reason":"<razón>"}]}',
    "Incluye todos los ids, sin texto adicional alrededor del JSON.",
  ].join("\n");

  const promptPath = path.join(judgeDir, "judge-prompt.md");
  writeFile(promptPath, prompt);

  const env = {
    ...ctx.env,
    TRACKER_FILE: path.join(judgeDir, "tracker.jsonl"),
    EVAL_RUN_DIR: judgeDir,
    EVAL_REPO_DIR: judgeDir,
    EVAL_SCENARIO: `judge:${scenario.key}`,
    EVAL_MODEL: judgeModel.key,
  };

  const preparedEnv = judgeModel.adapter.prepare
    ? await judgeModel.adapter.prepare({
        runDir: judgeDir,
        repoDir: judgeDir,
        size: judgeModel.size,
        env,
        model: judgeModel.model,
      })
    : env;

  const built = judgeModel.adapter.build({
    cwd: judgeDir,
    prompt,
    model: judgeModel.model,
    size: judgeModel.size,
    sizeMode: judgeModel.sizeMode,
    command: judgeModel.command,
  });

  const run = await judgeModel.adapter.run({
    ...built,
    cwd: judgeDir,
    env: preparedEnv,
    timeoutMs,
  });

  writeFile(path.join(judgeDir, "stdout.log"), run.stdout);
  writeFile(path.join(judgeDir, "stderr.log"), run.stderr);

  const verdictPath = path.join(judgeDir, "verdict.json");
  let verdict = null;
  let error = null;

  if (!fs.existsSync(verdictPath)) {
    error = "El juez no escribió verdict.json";
  } else {
    try {
      verdict = parseVerdict(fs.readFileSync(verdictPath, "utf8"));
    } catch (parseError) {
      error = `verdict.json no es JSON válido: ${parseError.message}`;
    }
  }

  let criteria = [];
  if (verdict) {
    if (!Array.isArray(verdict.criteria)) {
      error = "verdict.json no contiene un array `criteria`";
    } else {
      const actual = new Map(verdict.criteria.map((criterion) => [criterion.id, criterion]));
      criteria = scenario.judge.map((criterion) => {
        const value = actual.get(criterion.id);
        return {
          id: criterion.id,
          question: criterion.question,
          pass: typeof value?.pass === "boolean" ? value.pass : null,
          reason: typeof value?.reason === "string" ? value.reason : "",
        };
      });

      const invalid = criteria.filter((criterion) => criterion.pass === null).map((c) => c.id);
      if (invalid.length > 0) {
        error = `Criterios ausentes o inválidos: ${invalid.join(", ")}`;
      }
    }
  }

  if (run.exitCode !== 0 && !error) {
    error = `El juez terminó con exit code ${run.exitCode}`;
  }

  return {
    model: judgeModel.key,
    error,
    criteria,
    run: {
      exitCode: run.exitCode,
      signal: run.signal,
      timedOut: run.timedOut,
      durationMs: run.durationMs,
    },
    paths: {
      dir: judgeDir,
      context: contextPath,
      prompt: promptPath,
      verdict: verdictPath,
      stdout: path.join(judgeDir, "stdout.log"),
      stderr: path.join(judgeDir, "stderr.log"),
    },
  };
}

function parseVerdict(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    // Los modelos a veces envuelven el JSON en un bloque de Markdown.
  }

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    return JSON.parse(fenced[1]);
  }

  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return JSON.parse(raw.slice(start, end + 1));
  }

  throw new Error("no se encontró un objeto JSON");
}

function buildJudgeContext(scenario, ctx) {
  const issue = ctx.tracker.issues[0];
  const metadata = issue
    ? {
        number: issue.number,
        title: issue.title,
        labels: issue.labels,
        repo: issue.repo,
      }
    : null;

  return [
    "# Contexto de la evaluación",
    "",
    "## Conversación previa (seed del escenario)",
    "",
    scenario.text,
    "",
    "## Spec publicada en el tracker",
    "",
    issue?.body ?? "(no se creó ningún issue)",
    "",
    "## Metadatos del issue",
    "",
    "```json",
    JSON.stringify(metadata, null, 2),
    "```",
    "",
    "## Resultado de la ejecución",
    "",
    `- exitCode: ${ctx.run.exitCode}`,
    `- timedOut: ${ctx.run.timedOut}`,
    `- durationMs: ${ctx.run.durationMs}`,
    "",
    "## Salida final del agente (truncada)",
    "",
    "```",
    truncate(ctx.run.stdout, 4000),
    "```",
    "",
  ].join("\n");
}
