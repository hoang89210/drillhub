import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";
import { submitInclSheet } from "@/lib/monitor/server";
import type { InclSheetRow } from "@/lib/monitor/inclSheet";

export const dynamic = "force-dynamic";

const num = (v: unknown): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Baseline = earliest inclinometer cycle of this point before the chosen date. */
export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId") ?? "";
  const instrumentId = url.searchParams.get("instrumentId") ?? "";
  const surveyedAt = url.searchParams.get("surveyedAt") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(instrumentId)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu dự án hoặc điểm đo.");
  }
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const pool = getPool();
  const instrument = await pool.query<{ code: string; pipe_top_elevation_m: string | null }>(
    `select code, pipe_top_elevation_m from monitor.instrument
      where id=$1 and project_id=$2 and type_code='inclinometer'`,
    [instrumentId, projectId],
  );
  if (!instrument.rows[0]) return jsonError(404, "NO_POINT", "Điểm inclinometer không thuộc dự án này.");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(surveyedAt) ? surveyedAt : "9999-12-31";
  const baseline = await pool.query<{ depth_m: string; a_plus: string | null; a_minus: string | null; b_plus: string | null; b_minus: string | null }>(
    `select m.depth_m, m.a_plus, m.a_minus, m.b_plus, m.b_minus
       from monitor.meas_incl m
       join monitor.survey_cycle c on c.id = m.cycle_id
      where m.instrument_id=$1
        and c.surveyed_at::date = (
          select min(c2.surveyed_at::date)
            from monitor.survey_cycle c2
            join monitor.meas_incl m2 on m2.cycle_id = c2.id
           where m2.instrument_id=$1 and c2.surveyed_at::date < $2::date
        )`,
    [instrumentId, date],
  );
  const cycle = await pool.query<{ cycle_no: number }>(
    `select cycle_no from monitor.survey_cycle c
      where c.project_id=$1 and c.type_code='inclinometer' and c.surveyed_at::date=$2::date
        and exists (select 1 from monitor.meas_incl m where m.cycle_id=c.id and m.instrument_id=$3)
      limit 1`,
    [projectId, date, instrumentId],
  );
  const next = await pool.query<{ n: number }>(
    `select coalesce(max(c.cycle_no), 0) + 1 as n
       from monitor.survey_cycle c
       join monitor.meas_incl m on m.cycle_id = c.id
      where m.instrument_id=$1`,
    [instrumentId],
  );
  const pipe = instrument.rows[0].pipe_top_elevation_m;
  return NextResponse.json({
    ok: true,
    code: instrument.rows[0].code,
    pipeTopM: pipe === null ? null : Number(pipe),
    cycleNo: cycle.rows[0]?.cycle_no ?? next.rows[0]?.n ?? 1,
    baseline: baseline.rows.flatMap((r) => {
      if (r.a_plus === null || r.a_minus === null || r.b_plus === null || r.b_minus === null) return [];
      return [{
        depth: Number(r.depth_m),
        diffA: Number(r.a_plus) - Number(r.a_minus),
        diffB: Number(r.b_plus) - Number(r.b_minus),
      }];
    }),
  });
});

export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const instrumentId = String(body.instrumentId ?? "");
  const surveyedAt = String(body.surveyedAt ?? "");
  const cycleNo = Number(body.cycleNo);
  const factor = Number(body.factor);
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(instrumentId) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt) || !Number.isInteger(cycleNo) || cycleNo < 0 || !Number.isFinite(factor) || factor === 0) {
    return jsonError(400, "BAD_ENTRY", "Thiếu dự án, điểm, ngày, chu kỳ hoặc hệ số đầu đo.");
  }
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const raw = Array.isArray(body.rows) ? body.rows as Array<Record<string, unknown>> : [];
  if (raw.length === 0 || raw.length > 500) return jsonError(400, "BAD_ROWS", "Bảng cần từ 1 đến 500 độ sâu.");
  const rows: InclSheetRow[] = raw.map((r) => ({
    depth: Number(r.depth),
    elevation: num(r.elevation),
    a0: num(r.a0), a180: num(r.a180), b0: num(r.b0), b180: num(r.b180),
    incA: num(r.incA), cumA: num(r.cumA), incB: num(r.incB), cumB: num(r.cumB),
    sumA: num(r.sumA), sumB: num(r.sumB),
    locks: {},
  }));
  if (rows.some((r) => !Number.isFinite(r.depth))) return jsonError(400, "BAD_DEPTH", "Độ sâu không hợp lệ.");
  const saved = await submitInclSheet({
    projectId, instrumentId, cycleNo, surveyedAt, factor, actor: s.sub, rows,
    partyName: typeof body.partyName === "string" && body.partyName.trim() ? body.partyName.trim().slice(0, 200) : undefined,
    machineNo: typeof body.machineNo === "string" && body.machineNo.trim() ? body.machineNo.trim().slice(0, 80) : undefined,
    pointCode: typeof body.pointCode === "string" && body.pointCode.trim() ? body.pointCode.trim().slice(0, 80) : undefined,
    avgA: num(body.avgA), avgB: num(body.avgB),
  });
  return NextResponse.json({ ok: true, ...saved });
});
