import { NextRequest, NextResponse } from "next/server";
import { claudeSessionManager } from "@/lib/claude-session-manager";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const sessionId = request.nextUrl.searchParams.get("sessionId");
  if (!sessionId) {
    return NextResponse.json({ error: "Missing 'sessionId' query parameter" }, { status: 400 });
  }

  const session = claudeSessionManager.getSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json({ messages: session.messages });
}
