import { NextRequest, NextResponse } from "next/server";
import { readFile, writeFile, mkdir, copyFile } from "fs/promises";
import path from "path";

export async function POST(request: NextRequest) {
  let body: { projectPath?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { projectPath } = body;

  if (!projectPath || typeof projectPath !== "string" || !projectPath.startsWith("/") || projectPath.includes("..")) {
    return NextResponse.json({ error: "Invalid projectPath" }, { status: 400 });
  }

  const ralphDir = path.join(projectPath, "scripts", "ralph");

  try {
    // Read prd.json to get branchName for archive folder name
    let branchName = "unknown";
    try {
      const prdContent = await readFile(path.join(ralphDir, "prd.json"), "utf-8");
      const prd = JSON.parse(prdContent);
      branchName = prd.branchName || "unknown";
    } catch {
      // use default
    }

    // Create archive directory: archive/{YYYY-MM-DD}-{branchName}/
    const dateStr = new Date().toISOString().split("T")[0];
    const safeBranchName = branchName.replace(/[/\\]/g, "-");
    const archiveDir = path.join(ralphDir, "archive", `${dateStr}-${safeBranchName}`);
    await mkdir(archiveDir, { recursive: true });

    // Copy prd.json and progress.txt to archive
    const filesToArchive = ["prd.json", "progress.txt"];
    for (const file of filesToArchive) {
      try {
        await copyFile(path.join(ralphDir, file), path.join(archiveDir, file));
      } catch {
        // File may not exist, skip
      }
    }

    // Reset progress.txt to initial header
    const initialHeader = `# Ralph Progress Log\nStarted: ${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}\n---\n`;
    await writeFile(path.join(ralphDir, "progress.txt"), initialHeader, "utf-8");

    return NextResponse.json({
      success: true,
      archivePath: archiveDir,
    });
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to archive: ${error}` },
      { status: 500 }
    );
  }
}
