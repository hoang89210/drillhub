import { NextResponse } from "next/server";
import { dataSource, repositoryMode } from "@/lib/data";
import { checkDb } from "@/lib/data/dbcheck";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await checkDb();
  return NextResponse.json(
    {
      ok: true,
      dataSource: dataSource(),
      repository: repositoryMode(),
      db: { dbOk: db.dbOk, configured: db.configured, latencyMs: db.latencyMs, schemaTables: db.schemaTables, errorCode: db.errorCode },
      time: new Date().toISOString(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
