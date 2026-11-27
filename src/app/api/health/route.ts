import { NextResponse } from "next/server";
import { dataSource } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Public liveness only: no DB connection, no config details (QA PR2 #6). DB details: /api/health/db. */
export async function GET() {
  return NextResponse.json({ ok: true, dataSource: dataSource(), time: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
}
