import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";

/** Partners already stored on the project. No new catalogue. */
export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const q = await getPool().query<{ id: string; role: string; name: string }>(
    `select id, role, name from monitor.project_party where project_id=$1 order by sign_order, name`,
    [projectId],
  );
  return NextResponse.json({ ok: true, parties: q.rows });
});
