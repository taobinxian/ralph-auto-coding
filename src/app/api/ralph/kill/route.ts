import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  let body: { pid?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { pid } = body;
  if (!pid || typeof pid !== "number") {
    return NextResponse.json({ error: "Missing or invalid 'pid' field" }, { status: 400 });
  }

  try {
    process.kill(pid, "SIGTERM");
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false, error: "Process not found or already exited" });
  }
}
