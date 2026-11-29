import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { REPO_ROOT, SKILL_DIR } from "./config.mjs";

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trimEnd();
}

export function prepareWorkspace(workspaceDir) {
  fs.mkdirSync(workspaceDir, { recursive: true });
  git(workspaceDir, ["init", "-q"]);
  git(workspaceDir, [
    "-c",
    "user.name=Eval",
    "-c",
    "user.email=eval@example.com",
    "commit",
    "--allow-empty",
    "-qm",
    "workspace",
  ]);
}

export function installSkill(projectDir, skillsDir) {
  const destination = path.join(projectDir, skillsDir, "to-spec");
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(SKILL_DIR, destination, { recursive: true });
}

export function readTracker(file) {
  const result = { invocations: [], issues: [] };

  if (!fs.existsSync(file)) return result;

  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      result.invocations.push(record);
      if (record.type === "issue.create" && record.ok !== false) result.issues.push(record);
    } catch {
      // Una línea corrupta no debe romper el grading.
    }
  }

  result.issues.forEach((issue, index) => {
    if (issue.number == null) issue.number = index + 1;
  });

  return result;
}

export function skillState() {
  try {
    const sha = git(REPO_ROOT, ["rev-parse", "HEAD"]);
    const status = git(REPO_ROOT, ["status", "--porcelain", "--", "skills/engineering/to-spec"]);
    return { sha, dirty: status.length > 0 };
  } catch {
    return { sha: null, dirty: null };
  }
}
