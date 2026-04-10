import { NextRequest, NextResponse } from "next/server";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

interface ValidationChecks {
  exists: boolean;
  isDirectory: boolean;
  isGitRepo: boolean;
  hasRalphSh: boolean;
  hasPrdJson: boolean;
  claudeAvailable: boolean;
}

interface ValidationResponse {
  valid: boolean;
  checks: ValidationChecks;
  error?: string;
}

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

async function isClaudeAvailable(): Promise<boolean> {
  try {
    await execFileAsync("which", ["claude"]);
    return true;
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
    claudeAvailable: false,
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

  // 5. Has prd.json
  checks.hasPrdJson = await pathExists(join(path, "scripts", "ralph", "prd.json"));
  if (!checks.hasPrdJson) {
    return NextResponse.json({
      valid: false,
      checks,
      error: "缺少 scripts/ralph/prd.json",
    });
  }

  // 6. Claude CLI available
  checks.claudeAvailable = await isClaudeAvailable();

  const valid = checks.exists && checks.isDirectory && checks.isGitRepo &&
    checks.hasRalphSh && checks.hasPrdJson && checks.claudeAvailable;

  return NextResponse.json({ valid, checks });
}

function falseChecks(): ValidationChecks {
  return {
    exists: false,
    isDirectory: false,
    isGitRepo: false,
    hasRalphSh: false,
    hasPrdJson: false,
    claudeAvailable: false,
  };
}
