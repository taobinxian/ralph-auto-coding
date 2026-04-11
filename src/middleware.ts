import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Try to get token from Cookie first, then from Authorization header
  let token = request.cookies.get("token")?.value;
  if (!token) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.slice(7);
    }
  }

  const payload = token ? await verifyToken(token) : null;

  if (!payload) {
    // API routes: return 401 JSON
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    // Page routes: redirect to /login
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // Token valid: inject user info headers and proceed
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-user-id", payload.sub);
  requestHeaders.set("x-user-name", payload.username);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - /api/auth/login
     * - /api/auth/register
     * - /login
     * - /_next/ (Next.js internals)
     * - /favicon.ico
     */
    "/((?!api/auth/login|api/auth/register|login|_next/|favicon\\.ico).*)",
  ],
};
