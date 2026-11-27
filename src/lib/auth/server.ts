import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getRepository } from "@/lib/data";
import { type Permission, can } from "./roles";
import { SESSION_COOKIE, type Session, sessionSecret, verifySession } from "./session";

export async function currentSession(): Promise<Session | null> {
  const jar = await cookies();
  const s = verifySession(jar.get(SESSION_COOKIE)?.value, sessionSecret());
  if (!s) return null;
  // Server-side logout: a revoked jti is rejected on every instance (Postgres) — QA PR2 #7.
  const repo = await getRepository();
  if (await repo.isSessionRevoked(s.jti)) return null;
  return s;
}

/** For route handlers: returns the session, or a 401/403 JSON response. */
export async function requirePermission(p: Permission): Promise<Session | NextResponse> {
  const s = await currentSession();
  if (!s) return NextResponse.json({ error: "UNAUTHENTICATED", message: "Cần đăng nhập." }, { status: 401 });
  if (!can(s.role, p)) return NextResponse.json({ error: "FORBIDDEN", message: "Tài khoản không có quyền thực hiện thao tác này." }, { status: 403 });
  return s;
}

/** Cron/machine auth: `Authorization: Bearer $CRON_SECRET` (constant-time compare). */
export function checkCronAuth(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}
