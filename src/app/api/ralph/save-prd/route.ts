import { NextRequest, NextResponse } from "next/server";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";

interface SavePrdRequest {
  projectPath: string;
  prd: Record<string, unknown>;
}

interface SavePrdResponse {
  success: boolean;
  overwritten?: boolean;
  error?: string;
}

const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/private"];

export async function POST(
  request: NextRequest
): Promise<NextResponse<SavePrdResponse>> {
  let body: SavePrdRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { projectPath, prd } = body;

  // Validate projectPath
  if (!projectPath || typeof projectPath !== "string") {
    return NextResponse.json(
      { success: false, error: "Missing or invalid 'projectPath' field" },
      { status: 400 }
    );
  }

  if (!projectPath.startsWith("/")) {
    return NextResponse.json(
      { success: false, error: "projectPath must be an absolute path" },
      { status: 400 }
    );
  }

  if (projectPath.includes("..")) {
    return NextResponse.json(
      { success: false, error: "projectPath must not contain '..' traversal" },
      { status: 400 }
    );
  }

  if (BLOCKED_PREFIXES.some((prefix) => projectPath.startsWith(prefix))) {
    return NextResponse.json(
      { success: false, error: "Access to system directories is not allowed" },
      { status: 403 }
    );
  }

  // Validate prd object
  if (!prd || typeof prd !== "object") {
    return NextResponse.json(
      { success: false, error: "Missing or invalid 'prd' field" },
      { status: 400 }
    );
  }

  if (!prd.project || !prd.branchName || !prd.userStories) {
    return NextResponse.json(
      {
        success: false,
        error:
          "PRD must contain 'project', 'branchName', and 'userStories' fields",
      },
      { status: 400 }
    );
  }

  const filePath = join(projectPath, "scripts", "ralph", "prd.json");

  // Check if file already exists
  let overwritten = false;
  try {
    await access(filePath);
    overwritten = true;
  } catch {
    // File does not exist
  }

  try {
    // Ensure directory exists
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(prd, null, 2) + "\n", "utf-8");
    return NextResponse.json({ success: true, overwritten });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown write error";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
