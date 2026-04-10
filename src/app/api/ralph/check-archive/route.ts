import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";

export async function GET(request: NextRequest) {
  const projectPath = request.nextUrl.searchParams.get("projectPath");

  if (!projectPath || !projectPath.startsWith("/") || projectPath.includes("..")) {
    return NextResponse.json(
      { error: "Invalid projectPath" },
      { status: 400 }
    );
  }

  const ralphDir = path.join(projectPath, "scripts", "ralph");

  try {
    // Read prd.json to get current branchName
    let currentBranch: string | null = null;
    try {
      const prdContent = await readFile(path.join(ralphDir, "prd.json"), "utf-8");
      const prd = JSON.parse(prdContent);
      currentBranch = prd.branchName || null;
    } catch {
      // prd.json doesn't exist or is invalid
    }

    // Read .last-branch
    let lastBranch: string | null = null;
    try {
      lastBranch = (await readFile(path.join(ralphDir, ".last-branch"), "utf-8")).trim();
    } catch {
      // .last-branch doesn't exist
    }

    // Read progress.txt and check if it has substantial content
    let hasProgress = false;
    try {
      const progressContent = await readFile(path.join(ralphDir, "progress.txt"), "utf-8");
      const lines = progressContent.split("\n").filter((l) => l.trim() !== "");
      hasProgress = lines.length > 5;
    } catch {
      // progress.txt doesn't exist
    }

    // needsArchive: .last-branch exists, differs from current branchName, and progress has content
    const needsArchive =
      lastBranch !== null &&
      currentBranch !== null &&
      lastBranch !== currentBranch &&
      hasProgress;

    return NextResponse.json({
      needsArchive,
      currentBranch,
      lastBranch,
      hasProgress,
    });
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to check archive status: ${error}` },
      { status: 500 }
    );
  }
}
