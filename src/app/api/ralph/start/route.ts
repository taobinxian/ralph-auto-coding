import { NextRequest, NextResponse } from "next/server";
import { processManager } from "@/lib/process-manager";
import { readFile, writeFile } from "fs/promises";
import path from "path";

export async function POST(request: NextRequest) {
  let body: { projectPath?: string; maxIterations?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { projectPath, maxIterations } = body;

  if (!projectPath || typeof projectPath !== "string") {
    return NextResponse.json(
      { error: "Missing or invalid 'projectPath' field" },
      { status: 400 }
    );
  }

  if (!projectPath.startsWith("/")) {
    return NextResponse.json(
      { error: "projectPath must be an absolute path" },
      { status: 400 }
    );
  }

  if (projectPath.includes("..")) {
    return NextResponse.json(
      { error: "projectPath must not contain '..' traversal" },
      { status: 400 }
    );
  }

  let taskId: string;
  try {
    taskId = await processManager.start(projectPath, maxIterations);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start Ralph runner";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  // Update .last-branch with current prd.json branchName
  try {
    const prdPath = path.join(projectPath, "scripts", "ralph", "prd.json");
    const prdContent = await readFile(prdPath, "utf-8");
    const prd = JSON.parse(prdContent);
    if (prd.branchName) {
      const lastBranchPath = path.join(projectPath, "scripts", "ralph", ".last-branch");
      await writeFile(lastBranchPath, prd.branchName, "utf-8");
    }
  } catch {
    // Non-critical: ignore if prd.json doesn't exist or can't write
  }

  return NextResponse.json({ taskId });
}
