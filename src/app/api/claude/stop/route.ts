import { NextRequest, NextResponse } from "next/server";
import { claudeSessionManager } from "@/lib/claude-session-manager";

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: { sessionId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { sessionId } = body;
  if (!sessionId || typeof sessionId !== "string") {
    return NextResponse.json({ error: "Missing or invalid 'sessionId' field" }, { status: 400 });
  }

  const result = claudeSessionManager.stop(sessionId);
  if (!result.success) {
    return NextResponse.json({ success: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}
