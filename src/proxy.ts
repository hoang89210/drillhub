import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/lib/auth/session";

/** Public paths: login, health, and cron (cron routes check Bearer $CRON_SECRET themselves). */
const PUBLIC = [
  /^\/login$/, /^\/api\/auth\/login$/, /^\/api\/health(\/db)?$/, /^\/api\/cron\//,
  /^\/maplibre-gl-worker\.mjs$/, // MapLibre module worker — no session, loaded by the browser.
];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const session = verifySession(req.cookies.get(SESSION_COOKIE)?.value, sessionSecret());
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
