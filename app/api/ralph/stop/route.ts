import { NextRequest, NextResponse } from "next/server";
import { processManager } from "@/lib/process-manager";

export async function POST(request: NextRequest) {
  let body: { taskId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { taskId } = body;

  if (!taskId || typeof taskId !== "string") {
    return NextResponse.json(
      { error: "Missing or invalid 'taskId' field" },
      { status: 400 }
    );
  }

  const success = processManager.stop(taskId);

  return NextResponse.json({ success });
}
