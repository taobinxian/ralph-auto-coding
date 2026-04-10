import { NextResponse } from "next/server";
import { claudeSessionManager } from "@/lib/claude-session-manager";

export async function GET(): Promise<NextResponse> {
  const sessions = claudeSessionManager.getAll();

  const summaries = sessions.map((s) => {
    const lastUserMsg = [...s.messages].reverse().find((m) => m.role === "user");
    const dirName = s.projectPath.split("/").filter(Boolean).pop() || s.projectPath;

    return {
      sessionId: s.sessionId,
      projectPath: s.projectPath,
      projectName: dirName,
      status: s.status,
      createdAt: s.createdAt,
      messageCount: s.messages.length,
      lastMessage: lastUserMsg
        ? lastUserMsg.content.slice(0, 50)
        : null,
    };
  });

  // Sort by createdAt descending (newest first)
  summaries.sort((a, b) => b.createdAt - a.createdAt);

  return NextResponse.json({ sessions: summaries });
}
