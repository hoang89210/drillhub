import { NextResponse } from "next/server";
import { authenticate } from "@/lib/auth/users";
import { authenticateDbUser } from "@/lib/auth/dbUsers";
import { SESSION_COOKIE, SESSION_TTL_S, sessionSecret, signSession } from "@/lib/auth/session";
import { jsonError, safe } from "@/lib/http";
import { getAuthStore } from "@/lib/data";
import { LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS, clientIp, limiterKey } from "@/lib/util/ratelimit";
import { randomBytes } from "node:crypto";

/**
 * Login. Limiter (QA PR2 #5): FAILED attempts only, per IP and per email, 10 per 15 min, stored via
 * the auth store (Postgres drill.login_attempt => shared by all serverless instances).
 */
export const POST = safe(async (req: Request) => {
  const secret = sessionSecret();
  if (!secret) return jsonError(503, "NOT_CONFIGURED", "Máy chủ chưa cấu hình SESSION_SECRET.");
  let body: { email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "BAD_JSON", "Dữ liệu gửi lên không hợp lệ.");
  }
  if (typeof body?.email !== "string" || typeof body?.password !== "string" || body.email.length > 200 || body.password.length > 200) {
    return jsonError(400, "BAD_REQUEST", "Cần email và mật khẩu.");
  }
  const repo = await getAuthStore();
  const keys = [limiterKey("ip", clientIp(req.headers)), limiterKey("email", body.email)];
  const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString();
  const counts = await Promise.all(keys.map((k) => repo.countLoginFailures(k, since)));
  if (counts.some((n) => n >= LOGIN_MAX_FAILURES)) {
    return jsonError(429, "RATE_LIMITED", "Thử đăng nhập sai quá nhiều lần. Vui lòng đợi 15 phút.", undefined, { "Retry-After": String(LOGIN_WINDOW_MS / 1000) });
  }
  const dbUser = await authenticateDbUser(body.email, body.password).catch(() => null);
  const user = dbUser ?? authenticate(body.email, body.password);
  if (!user) {
    const at = new Date().toISOString();
    await Promise.all(keys.map((k) => repo.recordLoginFailure(k, at)));
    return jsonError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  const token = signSession({ sub: user.email, role: user.role, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S, jti: randomBytes(18).toString("base64url") }, secret);
  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_S });
  return res;
});
