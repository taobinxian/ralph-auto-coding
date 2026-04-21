import { NextRequest, NextResponse } from "next/server";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { ValidationChecks, ValidationResponse } from "@/types";
import { readPrdCli, whichCli, installHint, isCodexDisabled } from "@/lib/cli-detect";

async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    const s = await stat(p);
    return s.isDirectory();
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse<ValidationResponse>> {
  let body: { path?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { valid: false, checks: falseChecks(), error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { path } = body;

  if (!path || typeof path !== "string") {
    return NextResponse.json(
      { valid: false, checks: falseChecks(), error: "Missing or invalid 'path' field" },
      { status: 400 }
    );
  }

  // Security: must be absolute path
  if (!path.startsWith("/")) {
    return NextResponse.json(
      { valid: false, checks: falseChecks(), error: "Path must be an absolute path" },
      { status: 400 }
    );
  }

  // Security: no path traversal
  if (path.includes("..")) {
    return NextResponse.json(
      { valid: false, checks: falseChecks(), error: "Path must not contain '..' traversal" },
      { status: 400 }
    );
  }

  const checks: ValidationChecks = {
    exists: false,
    isDirectory: false,
    isGitRepo: false,
    hasRalphSh: false,
    hasPrdJson: false,
    cliName: "claude",
    cliAvailable: false,
    cliExplicit: false,
  };

  // 1. Path exists
  checks.exists = await pathExists(path);
  if (!checks.exists) {
    return NextResponse.json({
      valid: false,
      checks,
      error: "路径不存在",
    });
  }

  // 2. Is directory
  checks.isDirectory = await isDirectory(path);
  if (!checks.isDirectory) {
    return NextResponse.json({
      valid: false,
      checks,
      error: "路径不是一个目录",
    });
  }

  // 3. Is git repo
  checks.isGitRepo = await pathExists(join(path, ".git"));
  if (!checks.isGitRepo) {
    return NextResponse.json({
      valid: false,
      checks,
      error: "非Git仓库（缺少 .git 目录）",
    });
  }

  // 4. Has ralph.sh
  checks.hasRalphSh = await pathExists(join(path, "scripts", "ralph", "ralph.sh"));
  if (!checks.hasRalphSh) {
    return NextResponse.json({
      valid: false,
      checks,
      error: "缺少 scripts/ralph/ralph.sh",
    });
  }

  // 5. Has prd.json (optional - user creates via "生成 PRD")
  checks.hasPrdJson = await pathExists(join(path, "scripts", "ralph", "prd.json"));

  // 6. Determine CLI and check availability
  const cliInfo = await readPrdCli(path);
  checks.cliName = cliInfo.cliName;
  checks.cliExplicit = cliInfo.explicit;
  if (cliInfo.invalidCli) checks.cliConfigError = cliInfo.invalidCli;
  if (cliInfo.cliName === "codex" && isCodexDisabled()) {
    checks.cliConfigError =
      "codex CLI is disabled via RALPH_DISABLE_CODEX env var — switch prd.json cli to 'claude' to continue";
  }
  checks.cliAvailable = await whichCli(checks.cliName);

  // prd.json is NOT required for validation - user can create it after initialization
  const valid =
    checks.exists &&
    checks.isDirectory &&
    checks.isGitRepo &&
    checks.hasRalphSh &&
    checks.cliAvailable &&
    !checks.cliConfigError;

  const error = checks.cliConfigError
    ? checks.cliConfigError
    : !checks.cliAvailable
    ? installHint(checks.cliName)
    : undefined;

  return NextResponse.json({ valid, checks, ...(error ? { error } : {}) });
}

function falseChecks(): ValidationChecks {
  return {
    exists: false,
    isDirectory: false,
    isGitRepo: false,
    hasRalphSh: false,
    hasPrdJson: false,
    cliName: "claude",
    cliAvailable: false,
    cliExplicit: false,
  };
}
