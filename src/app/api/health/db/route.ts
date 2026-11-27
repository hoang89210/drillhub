import { NextResponse } from "next/server";
import { checkDb } from "@/lib/data/dbcheck";

export const dynamic = "force-dynamic";

/** Public DB connectivity probe: no row data, no connection string; only current_user/search_path/counts. */
export async function GET() {
  const v = await checkDb();
  return NextResponse.json(v, { status: v.dbOk || !v.configured ? 200 : 503, headers: { "cache-control": "no-store" } });
}
