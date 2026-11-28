import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { getMonitorSummary } from "@/lib/monitor/summary";
import { buildReportData } from "@/lib/report/data";
import { renderReportPdf } from "@/lib/report/pdf";
import { requireProjectAccess } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface ProjectRow {
  id: string; code: string; name: string; client_name: string | null; owner_name: string | null; location: string | null;
}
interface PartyRow { role: string; name: string; rep_name: string | null; rep_title: string | null; sign_order: number }

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const url = new URL(req.url);
  const pool = getPool();
  let projectId = url.searchParams.get("projectId");
  if (!projectId) {
    const r = await pool.query<{ id: string }>("select id from monitor.project order by created_at limit 1");
    projectId = r.rows[0]?.id;
  }
  if (!projectId) return jsonError(404, "NO_PROJECT", "Chưa có dự án trong hệ thống.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền xem dự án này.");

  const [summary, projectQ, partiesQ] = await Promise.all([
    getMonitorSummary(projectId),
    pool.query<ProjectRow>("select id,code,name,client_name,owner_name,location from monitor.project where id=$1", [projectId]),
    pool.query<PartyRow>("select role,name,rep_name,rep_title,sign_order from monitor.project_party where project_id=$1", [projectId]),
  ]);
  const p = projectQ.rows[0];
  const data = buildReportData({
    summary,
    project: p ? {
      code: p.code, name: p.name, client: p.client_name ?? undefined,
      owner: p.owner_name ?? undefined, location: p.location ?? undefined,
    } : undefined,
    parties: partiesQ.rows.map((x) => ({
      role: x.role, name: x.name, repName: x.rep_name ?? undefined,
      repTitle: x.rep_title ?? undefined, signOrder: x.sign_order,
    })),
  });
  const pdf = await renderReportPdf(data);
  const kind = url.searchParams.get("kind") === "cycle" ? "chu-ky" : "thang";
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="bao-cao-${kind}.pdf"`,
      "cache-control": "no-store",
    },
  });
});
