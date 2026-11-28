import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";
import { issueReport } from "@/lib/report/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const projectId = new URL(req.url).searchParams.get("projectId");
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền xem dự án này.");
  const q = await getPool().query(
    `select id,kind,period_from,period_to,format,filename,size_bytes,sha256,status,issued_at,created_by
     from monitor.report_export where project_id=$1 and status='issued' order by issued_at desc`, [projectId],
  );
  return NextResponse.json({ ok: true, reports: q.rows });
});

/** Issue a new immutable PDF (draft/report regeneration stays ephemeral). */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("send_report");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const projectId = String(body.projectId ?? "");
  const kind = body.kind === "cycle" ? "cycle" : "monthly";
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const date = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
  const issued = await issueReport(projectId, kind, s.sub, date(body.periodFrom), date(body.periodTo));
  return NextResponse.json({ ok: true, ...issued });
});
