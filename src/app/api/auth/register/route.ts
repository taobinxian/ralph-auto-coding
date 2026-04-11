import { NextRequest, NextResponse } from "next/server";
import { getUserByUsername, createUser } from "@/lib/user-store";
import type { RegisterResponse } from "@/types";

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

export async function POST(request: NextRequest): Promise<NextResponse<RegisterResponse>> {
  const body = await request.json();
  const { username, password } = body as { username: string; password: string };

  if (!username || !USERNAME_REGEX.test(username)) {
    return NextResponse.json(
      { success: false, error: "用户名需 3-20 字符，仅支持字母、数字、下划线" },
      { status: 400 }
    );
  }

  if (!password || password.length < 6) {
    return NextResponse.json(
      { success: false, error: "密码至少 6 个字符" },
      { status: 400 }
    );
  }

  const existing = await getUserByUsername(username);
  if (existing) {
    return NextResponse.json(
      { success: false, error: "用户名已存在" },
      { status: 409 }
    );
  }

  await createUser(username, password);

  return NextResponse.json({ success: true }, { status: 201 });
}
