import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";
import { sendIssuedReport } from "@/lib/report/service";

export const dynamic = "force-dynamic";

/** Send an issued report to project members. Dry-run unless explicitly enabled by Sa. */
export const POST = safe(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await requirePermission("send_report");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(400, "BAD_ID", "Mã báo cáo không hợp lệ.");
  const body = await req.json().catch(() => ({})) as { projectId?: string; recipients?: string[] };
  const projectId = String(body.projectId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const recipients = Array.isArray(body.recipients) ? body.recipients.filter(
    (e): e is string => typeof e === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e),
  ) : [];
  const result = await sendIssuedReport(projectId, id, s.sub, recipients);
  return NextResponse.json({ ok: true, ...result });
});
