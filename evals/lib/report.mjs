import { formatDuration } from "./util.mjs";

function aggregate(runs) {
  const groups = new Map();

  for (const run of runs) {
    const key = `${run.scenario}::${run.model.key}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }

  return [...groups.entries()].map(([key, groupRuns]) => {
    const [scenario, model] = key.split("::");
    const passed = groupRuns.filter((run) => run.passed).length;
    const checkIds = [...new Set(groupRuns.flatMap((run) => run.checks.map((check) => check.id)))];

    const checkRates = checkIds.map((id) => {
      const applicable = groupRuns.filter((run) => run.checks.some((check) => check.id === id));
      const ok = applicable.filter((run) =>
        run.checks.some((check) => check.id === id && check.pass),
      ).length;
      return { id, pass: ok, total: applicable.length };
    });

    const judgedRuns = groupRuns.filter(
      (run) => run.judge && Array.isArray(run.judge.criteria) && run.judge.criteria.length > 0,
    );
    const judgeErrors = groupRuns.filter((run) => run.judge?.error).length;
    const judgeTotal = judgedRuns.reduce((total, run) => total + run.judge.criteria.length, 0);
    const judgePass = judgedRuns.reduce(
      (total, run) => total + run.judge.criteria.filter((criterion) => criterion.pass === true).length,
      0,
    );

    return {
      scenario,
      model,
      runs: groupRuns.length,
      passed,
      passRate: passed / groupRuns.length,
      checkRates,
      judge: judgeTotal > 0 ? { pass: judgePass, total: judgeTotal, rate: judgePass / judgeTotal } : null,
      judgeErrors,
    };
  });
}

export function buildSummaryMarkdown(meta) {
  const lines = [];
  lines.push(`# Eval results — ${meta.timestamp}`);
  lines.push("");
  lines.push(`- Config: \`${meta.configPath}\``);
  lines.push(`- Judge: ${meta.judge ?? "off"}`);
  lines.push(`- Repeticiones: ${meta.repeat}`);
  lines.push(
    `- Skill: \`${meta.skill.sha ?? "unknown"}\`${meta.skill.dirty ? " (dirty)" : ""}`,
  );
  lines.push("");
  lines.push("## Runs");
  lines.push("");
  lines.push("| Escenario | Modelo | Run | Checks | Juez (info) | Resultado | Duración |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");

  for (const run of meta.runs) {
    const checks = `${run.checks.filter((check) => check.pass).length}/${run.checks.length}`;
    lines.push(
      `| ${run.scenario} | ${run.model.key} | ${run.runIndex}/${meta.repeat} | ${checks} | ${judgeLabel(run.judge)} | ${run.passed ? "PASS" : "FAIL"} | ${formatDuration(run.durationMs)} |`,
    );
  }

  lines.push("");
  lines.push("## Agregado");
  lines.push("");
  lines.push("| Escenario | Modelo | Runs | Pass rate | Checks | Juez (info) |");
  lines.push("| --- | --- | --- | --- | --- | --- |");

  for (const group of aggregate(meta.runs)) {
    const checks = group.checkRates
      .map((check) => `${check.id} ${check.pass}/${check.total}`)
      .join("<br>");
    lines.push(
      `| ${group.scenario} | ${group.model} | ${group.passed}/${group.runs} | ${Math.round(group.passRate * 100)}% | ${checks} | ${aggregateJudgeLabel(group)} |`,
    );
  }

  lines.push("");
  lines.push("## Artefactos");
  lines.push("");
  for (const run of meta.runs) {
    lines.push(`- \`${run.artifacts.result}\``);
  }
  lines.push("");

  return lines.join("\n");
}

export function printConsole(meta) {
  console.log("");
  console.log(`Eval run ${meta.timestamp}`);
  console.log(`  config: ${meta.configPath}`);
  console.log(`  judge:  ${meta.judge ?? "off"}`);
  console.log("");

  for (const run of meta.runs) {
    const checks = `${run.checks.filter((check) => check.pass).length}/${run.checks.length}`;
    const status = run.passed ? "PASS" : "FAIL";
    console.log(
      `[${status}] ${run.scenario} | ${run.model.key} | run ${run.runIndex}/${meta.repeat} | checks ${checks} | judge ${judgeLabel(run.judge)} | ${formatDuration(run.durationMs)}`,
    );
    if (!run.passed) {
      for (const check of run.checks.filter((item) => !item.pass)) {
        console.log(`       x ${check.id}: ${check.detail}`);
      }
    }
    if (run.judge?.error) {
      console.log(`       ! judge: ${run.judge.error}`);
    }
    console.log(`       artifacts: ${run.artifacts.result}`);
  }

  console.log("");
  for (const group of aggregate(meta.runs)) {
    console.log(
      `Aggregate ${group.scenario} | ${group.model} | ${group.passed}/${group.runs} runs (${Math.round(group.passRate * 100)}%) | judge ${aggregateJudgeLabel(group)}`,
    );
  }
  console.log("");
}

function judgeLabel(judge) {
  if (!judge) return "off";
  if (judge.error && (!judge.criteria || judge.criteria.length === 0)) return "error";
  const passed = judge.criteria.filter((criterion) => criterion.pass === true).length;
  return `${passed}/${judge.criteria.length}${judge.error ? " !" : ""}`;
}

function aggregateJudgeLabel(group) {
  if (group.judge) {
    return `${group.judge.pass}/${group.judge.total} (${Math.round(group.judge.rate * 100)}%)${group.judgeErrors ? " !" : ""}`;
  }
  if (group.judgeErrors > 0) return `error (${group.judgeErrors})`;
  return "off";
}
