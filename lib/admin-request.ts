/**
 * Admin check for requests handled by the custom server, outside Next.js.
 *
 * Imported by `server.ts`, which is compiled with plain `tsc`: use relative
 * imports only (no `@/` aliases).
 */
import type { IncomingMessage } from "node:http";
import { getToken } from "next-auth/jwt";
import { prisma } from "./prisma";

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

/**
 * True only for a signed-in, non-suspended admin. The role is read from the
 * database so that a demotion takes effect before the session token expires.
 */
export async function isAdminRequest(req: IncomingMessage): Promise<boolean> {
  const request = { headers: req.headers, cookies: parseCookies(req.headers.cookie) };
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  // NextAuth names the cookie differently over HTTPS, so try both names.
  const token =
    (await getToken({ req: request as any, secret, secureCookie: true })) ??
    (await getToken({ req: request as any, secret, secureCookie: false }));
  if (!token?.email) return false;

  const user = await prisma.user.findUnique({
    where: { email: token.email },
    select: { role: true, status: true },
  });
  return user?.role === "ADMIN" && user.status !== "SUSPENDED";
}
