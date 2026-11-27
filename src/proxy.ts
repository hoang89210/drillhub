import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/lib/auth/session";

/** Public paths: login, health, and machine endpoints that carry their own secret (cron, ingest). */
const PUBLIC = [/^\/login$/, /^\/api\/auth\/login$/, /^\/api\/health(\/db)?$/, /^\/api\/cron\//, /^\/api\/ingest\//, /^\/api\/iot\/ingest$/];

const ADMIN = /^\/(api\/)?admin(\/|$)/;
const FORBIDDEN_HTML = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>403 — DrillHub</title><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:system-ui,sans-serif;background:#0b1220;color:#e2e8f0;display:grid;place-items:center;min-height:100vh;margin:0">
<div style="text-align:center"><h1 style="font-size:20px">403 — Không có quyền</h1><p style="color:#94a3b8">Trang quản trị nguồn dữ liệu chỉ dành cho tài khoản quản trị (admin).</p><p><a style="color:#7dd3fc" href="/dashboard">← Về tổng quan</a></p></div></body></html>`;

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const session = verifySession(req.cookies.get(SESSION_COOKIE)?.value, sessionSecret());
  // Admin area: admin role only (pages + APIs re-check the session incl. revocation server-side).
  if (session && ADMIN.test(pathname) && session.role !== "admin") {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "FORBIDDEN", message: "Chỉ quản trị viên (admin) được dùng chức năng này." }, { status: 403 });
    return new NextResponse(FORBIDDEN_HTML, { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (session) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "UNAUTHENTICATED", message: "Cần đăng nhập." }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname + req.nextUrl.search)}` : "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico|jpg|webp)$).*)"],
};
