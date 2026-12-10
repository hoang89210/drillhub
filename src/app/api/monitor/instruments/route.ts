import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId");
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền xem dự án này.");
  const typeCode = url.searchParams.get("typeCode");
  const q = typeCode
    ? await getPool().query(
      "select id,code,location_desc,status,pipe_top_elevation_m from monitor.instrument where project_id=$1 and type_code=$2 order by code",
      [projectId, typeCode],
    )
    : await getPool().query(
      "select id,code,type_code,location_desc,status from monitor.instrument where project_id=$1 order by type_code,code",
      [projectId],
    );
  return NextResponse.json({ ok: true, instruments: q.rows });
});
