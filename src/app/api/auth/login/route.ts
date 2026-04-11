import { NextRequest, NextResponse } from "next/server";
import { getUserByUsername, verifyPassword } from "@/lib/user-store";
import { signToken } from "@/lib/auth";
import type { LoginResponse } from "@/types";

export async function POST(
  request: NextRequest
): Promise<NextResponse<LoginResponse>> {
  const body = await request.json();
  const { username, password } = body as { username: string; password: string };

  const user = await getUserByUsername(username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return NextResponse.json(
      { success: false, error: "用户名或密码错误" },
      { status: 401 }
    );
  }

  const token = await signToken({ sub: user.id, username: user.username });

  return NextResponse.json({ success: true, token });
}
