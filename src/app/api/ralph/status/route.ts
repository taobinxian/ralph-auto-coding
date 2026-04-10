import { NextResponse } from "next/server";
import { processManager } from "@/lib/process-manager";

export async function GET() {
  const tasks = processManager.getAll();
  return NextResponse.json({ tasks });
}
