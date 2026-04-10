import { NextResponse } from "next/server";
import { execSync } from "node:child_process";
import { readlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { processManager } from "@/lib/process-manager";
import type { RalphInstance, InstancesResponse } from "@/types";

const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/proc", "/dev", "/private"];

function isPathSafe(p: string): boolean {
  if (!p.startsWith("/")) return false;
  if (p.includes("..")) return false;
  return !BLOCKED_PREFIXES.some((prefix) => p.startsWith(prefix));
}

function getProcessCwd(pid: number): string | null {
  try {
    if (process.platform === "linux") {
      return readlinkSync(`/proc/${pid}/cwd`);
    }
    if (process.platform === "darwin") {
      const output = execSync(
        `lsof -a -p ${pid} -d cwd -Fn 2>/dev/null`,
        { encoding: "utf-8" }
      );
      for (const line of output.split("\n")) {
        if (line.startsWith("n")) {
          return line.slice(1);
        }
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

async function readProgress(
  projectPath: string
): Promise<{ projectName: string; totalStories: number; completedStories: number } | null> {
  try {
    const prdPath = join(projectPath, "scripts/ralph/prd.json");
    const content = await readFile(prdPath, "utf-8");
    const prd = JSON.parse(content);
    const stories: { passes?: boolean }[] = prd.userStories ?? [];
    return {
      projectName: prd.project ?? "",
      totalStories: stories.length,
      completedStories: stories.filter((s) => s.passes === true).length,
    };
  } catch {
    return null;
  }
}

export async function GET(): Promise<NextResponse<InstancesResponse>> {
  const instances: RalphInstance[] = [];
  const dashboardPids = new Set<number>();
  const dashboardPaths = new Set<string>();

  // Step 1: Dashboard-managed tasks
  const tasks = processManager.getAll();
  for (const task of tasks) {
    if (task.pid !== undefined) {
      dashboardPids.add(task.pid);
    }
    dashboardPaths.add(task.projectPath);
    instances.push({
      instanceId: task.taskId,
      pid: task.pid,
      projectPath: task.projectPath,
      status: task.status,
      startTime: task.startTime,
      source: "dashboard",
      progress: null, // will be filled in step below
    });
  }

  // Step 2: Scan ps for ralph.sh processes
  try {
    const psOutput = execSync("ps -eo pid,lstart,command", { encoding: "utf-8" });
    const lines = psOutput.split("\n");

    for (const line of lines) {
      // Match both ralph.sh (legacy) and RalphRunner's claude processes (contain CLAUDE.md in args)
      const isRalphProcess = line.includes("ralph.sh") || line.includes("scripts/ralph/CLAUDE.md");
      if (!isRalphProcess) continue;
      if (line.includes("grep")) continue;

      const trimmed = line.trim();
      // Parse PID (first number token)
      const pidMatch = trimmed.match(/^(\d+)/);
      if (!pidMatch) continue;
      const pid = parseInt(pidMatch[1], 10);

      // Skip if already managed by dashboard (by PID or by projectPath)
      if (dashboardPids.has(pid)) continue;

      // Get cwd for projectPath (need it early for path-based dedup)
      const cwd = getProcessCwd(pid);
      if (!cwd) continue;
      if (!isPathSafe(cwd)) continue;

      // Skip if same projectPath already has a dashboard or external instance
      if (dashboardPaths.has(cwd)) continue;

      // Also skip if we already added an external instance for this path
      const alreadyHasExternal = instances.some(
        (i) => i.source === "external" && i.projectPath === cwd
      );
      if (alreadyHasExternal) continue;

      // Parse lstart: after PID, before the command
      // Format: "  PID                          STARTED COMMAND"
      // lstart example: "Thu Apr 10 18:30:12 2026"
      // The command starts at first occurrence of a known command prefix or path
      const afterPid = trimmed.slice(pidMatch[0].length).trim();
      // lstart is typically 24 chars like "Thu Apr 10 18:30:12 2026"
      const lstartMatch = afterPid.match(
        /^([A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})/
      );
      let startTime = Date.now();
      if (lstartMatch) {
        const parsed = new Date(lstartMatch[1]).getTime();
        if (!isNaN(parsed)) {
          startTime = parsed;
        }
      }

      instances.push({
        instanceId: `ext-${pid}`,
        pid,
        projectPath: cwd,
        status: "running",
        startTime,
        source: "external",
        progress: null,
      });
    }
  } catch {
    // ps command failed, just return dashboard tasks
  }

  // Step 3: Attach progress to all instances
  await Promise.all(
    instances.map(async (inst) => {
      inst.progress = await readProgress(inst.projectPath);
    })
  );

  // Sort by startTime descending (newest first)
  instances.sort((a, b) => b.startTime - a.startTime);

  return NextResponse.json({ instances });
}
