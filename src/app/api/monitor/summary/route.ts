import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { getMonitorSummary } from "@/lib/monitor/summary";
import { requireProjectAccess } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";

async function firstProjectId(): Promise<string | undefined> {
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return undefined;
  const r = await getPool().query<{ id: string }>("select id from monitor.project order by created_at limit 1");
  return r.rows[0]?.id;
}

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  const requested = new URL(req.url).searchParams.get("projectId") ?? undefined;
  const projectId = requested ?? await firstProjectId();
  if (projectId && !(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền xem dự án này.");
  if (!projectId) return NextResponse.json({
    points: [], series: {}, thresholds: [], counts: { total: 0, level1: 0, level2: 0, level3: 0, openAlerts: 0 },
    note: "Chưa có dữ liệu quan trắc (DATA_SOURCE=memory hoặc chưa seed dự án).",
  });
  try {
    const cycleRaw = new URL(req.url).searchParams.get("cycleNo");
  const cycleNo = cycleRaw && /^\d+$/.test(cycleRaw) ? Number(cycleRaw) : undefined;
  const toDateRaw = new URL(req.url).searchParams.get("toDate");
  const toDate = toDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(toDateRaw) ? toDateRaw : undefined;
  return NextResponse.json(await getMonitorSummary(projectId, { cycleNo, toDate }));
  } catch {
    return jsonError(503, "DB_NOT_READY", "Chưa đọc được dữ liệu quan trắc.");
  }
});
