import { NextResponse } from "next/server";
import { can } from "@/lib/auth/roles";
import { checkCronAuth } from "@/lib/auth/server";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/lib/auth/session";
import { checkDb } from "@/lib/data/dbcheck";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

/**
 * DB connectivity probe (QA PR2 #6 / DECISIONS 12:27):
 *  - public: { ok } only (true/false), HTTP 200 / 503;
 *  - `Authorization: Bearer $CRON_SECRET` (Sa/ops) or an admin session: full details
 *    (currentUser, searchPath, schemaTables, postgis, latencyMs, sanitized errorCode).
 * The check itself is cached 10 s per instance.
 */
export async function GET(req: Request) {
  const v = await checkDb();
  const status = v.dbOk ? 200 : 503;
  let detailed = checkCronAuth(req);
  if (!detailed) {
    // Signature + role only (no DB lookup: this endpoint must work while the DB is down).
    const s = verifySession((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
    detailed = can(s?.role, "configure");
  }
  return NextResponse.json(detailed ? { ok: v.dbOk, ...v } : { ok: v.dbOk }, { status, headers: { "cache-control": "no-store" } });
}
