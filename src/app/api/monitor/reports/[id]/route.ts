import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";

export const GET = safe(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(400, "BAD_ID", "Mã báo cáo không hợp lệ.");
  const q = await getPool().query<{
    project_id: string; filename: string; content: Buffer | null; status: string;
  }>(
    "select project_id,filename,content,status from monitor.report_export where id=$1", [id],
  );
  const row = q.rows[0];
  if (!row || row.status !== "issued" || !row.content) return jsonError(404, "NOT_FOUND", "Báo cáo chưa phát hành.");
  if (!(await requireProjectAccess(s, row.project_id))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền xem dự án này.");
  return new Response(new Uint8Array(row.content), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${row.filename}"`,
      "cache-control": "no-store",
    },
  });
});
