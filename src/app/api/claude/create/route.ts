import { NextRequest, NextResponse } from "next/server";
import { claudeSessionManager } from "@/lib/claude-session-manager";

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: { projectPath?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { projectPath } = body;
  if (!projectPath || typeof projectPath !== "string") {
    return NextResponse.json({ error: "Missing or invalid 'projectPath' field" }, { status: 400 });
  }

  if (!projectPath.startsWith("/") || projectPath.includes("..")) {
    return NextResponse.json({ error: "Invalid project path" }, { status: 400 });
  }

  const sessionId = claudeSessionManager.create(projectPath);
  return NextResponse.json({ sessionId });
}
