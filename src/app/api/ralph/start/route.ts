import { NextRequest, NextResponse } from "next/server";
import { processManager } from "@/lib/process-manager";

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

  const taskId = processManager.start(projectPath, maxIterations);

  return NextResponse.json({ taskId });
}
