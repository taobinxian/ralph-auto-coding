/**
 * Client-side JWT payload decoder (no signature verification).
 * Security verification is handled by the server-side middleware.
 */

interface TokenPayload {
  sub: string;
  username: string;
  exp?: number;
  iat?: number;
}

export function getTokenPayload(): TokenPayload | null {
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("token="));
  if (!match) return null;

  const token = match.split("=")[1];
  if (!token) return null;

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const payload = JSON.parse(atob(parts[1])) as TokenPayload;
    return payload;
  } catch {
    return null;
  }
}
