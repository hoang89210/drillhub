import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/lib/auth/session";
import { getRepository } from "@/lib/data";
import { safe } from "@/lib/http";

/** Logout = revoke the session id server-side (until its expiry) + clear the cookie. */
export const POST = safe(async () => {
  const jar = await cookies();
  const s = verifySession(jar.get(SESSION_COOKIE)?.value, sessionSecret());
  if (s) {
    const repo = await getRepository();
    await repo.revokeSession(s.jti, new Date(s.exp * 1000).toISOString());
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return res;
});
