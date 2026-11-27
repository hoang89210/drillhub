import { NextResponse } from "next/server";
import { authenticate } from "@/lib/auth/users";
import { SESSION_COOKIE, SESSION_TTL_S, sessionSecret, signSession } from "@/lib/auth/session";
import { jsonError, safe } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/util/ratelimit";

export const POST = safe(async (req: Request) => {
  const ip = clientIp(req.headers);
  const rl = rateLimit(`login:${ip}`, 10, 15 * 60_000);
  if (!rl.ok) return jsonError(429, "RATE_LIMITED", "Thử đăng nhập quá nhiều lần. Vui lòng đợi.", undefined, { "Retry-After": String(rl.retryAfterS) });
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
  const user = authenticate(body.email, body.password);
  if (!user) return jsonError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  const token = signSession({ sub: user.email, role: user.role, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S }, secret);
  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_S });
  return res;
});
