import { createHmac, timingSafeEqual } from "node:crypto";
import type { Role } from "./roles";

export const SESSION_COOKIE = "dh_session";
export const SESSION_TTL_S = 12 * 3600;

export interface Session {
  sub: string; // email
  role: Role;
  exp: number; // unix seconds
  /** Random session id — logout stores it in drill.revoked_session (server-side invalidation). */
  jti: string;
}

/** SESSION_SECRET is required in production; local dev falls back to a fixed dev-only secret. */
export function sessionSecret(): string | null {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV !== "production") return "dev-only-insecure-session-secret";
  return null;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function signSession(s: Session, secret: string): string {
  const body = b64url(JSON.stringify(s));
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySession(token: string | undefined, secret: string | null, nowS = Math.floor(Date.now() / 1000)): Session | null {
  if (!token || !secret) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  // Compare the canonical base64url text (not decoded bytes) so non-canonical encodings are rejected.
  const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("base64url"));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Session;
    if (typeof s.exp !== "number" || s.exp < nowS || typeof s.sub !== "string") return null;
    if (typeof s.jti !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(s.jti)) return null; // pre-jti cookies => re-login
    if (!["admin", "manager", "viewer"].includes(s.role)) return null;
    return s;
  } catch {
    return null;
  }
}

