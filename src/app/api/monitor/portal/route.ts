import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { accessibleProjectIds } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";

/** Projects visible to the current session (for the external TVGS/CĐT portal). */
export const GET = safe(async () => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) {
    return NextResponse.json({ ok: true, projects: [], note: "Chưa nối CSDL quan trắc." });
  }
  const allowed = await accessibleProjectIds(s);
  const q = allowed === null
    ? await getPool().query("select id,code,name,client_name,owner_name from monitor.project order by created_at desc")
    : allowed.length === 0
      ? { rows: [] as Array<{ id: string; code: string; name: string; client_name: string | null; owner_name: string | null }> }
      : await getPool().query(
        "select id,code,name,client_name,owner_name from monitor.project where id = any($1::uuid[]) order by created_at desc",
        [allowed],
      );
  return NextResponse.json({ ok: true, projects: q.rows });
});
