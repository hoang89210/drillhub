import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";
import { buildReportRaw, DEFAULT_PROBE_FACTOR, type ReportRawReading } from "@/lib/monitor/inclSheet";

export const dynamic = "force-dynamic";

const dateOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Light inclinometer table. Raw readings only; Kỳ đầu is the caller's date, never the earliest row. */
export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId") ?? "";
  const instrumentId = url.searchParams.get("instrumentId") ?? "";
  const surveyedAt = url.searchParams.get("surveyedAt") ?? "";
  const baselineAt = url.searchParams.get("baselineAt") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(instrumentId) || !dateOk(surveyedAt) || !dateOk(baselineAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu dự án, điểm, ngày xem hoặc kỳ đầu.");
  }
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const pool = getPool();
  const previousQ = await pool.query<{ d: Date | null }>(
    `select max(c.surveyed_at::date) as d
       from monitor.survey_cycle c
       join monitor.meas_incl m on m.cycle_id = c.id
      where m.instrument_id=$1 and c.project_id=$2 and c.type_code='inclinometer'
        and c.surveyed_at::date < $3::date`,
    [instrumentId, projectId, surveyedAt],
  );
  const previousAt = previousQ.rows[0]?.d ? new Date(previousQ.rows[0].d).toISOString().slice(0, 10) : null;
  const dates = [surveyedAt, baselineAt, ...(previousAt ? [previousAt] : [])];
  const readings = await pool.query<{
    surveyed_on: Date; depth_m: string; a_plus: string | null; a_minus: string | null;
    b_plus: string | null; b_minus: string | null; elevation: string | null;
  }>(
    `select c.surveyed_at::date as surveyed_on, m.depth_m, m.a_plus, m.a_minus, m.b_plus, m.b_minus, e.value as elevation
       from monitor.meas_incl m
       join monitor.survey_cycle c on c.id = m.cycle_id
       left join monitor.derived e on e.cycle_id = c.id and e.instrument_id = m.instrument_id
        and e.quantity = 'elevation_m' and e.depth_m = m.depth_m
      where m.instrument_id=$1 and c.project_id=$2 and c.type_code='inclinometer'
        and c.surveyed_at::date = any($3::date[])`,
    [instrumentId, projectId, dates],
  );
  const factorQ = await pool.query<{ value: string }>(
    `select d.value from monitor.derived d
       join monitor.survey_cycle c on c.id = d.cycle_id
      where d.instrument_id=$1 and d.quantity='probe_factor' and c.surveyed_at::date=$2::date
      limit 1`,
    [instrumentId, surveyedAt],
  );
  const byDate = new Map<string, ReportRawReading[]>();
  for (const r of readings.rows) {
    const day = new Date(r.surveyed_on).toISOString().slice(0, 10);
    const list = byDate.get(day) ?? [];
    list.push({
      depth: Number(r.depth_m),
      elevation: r.elevation === null ? null : Number(r.elevation),
      a0: r.a_plus === null ? null : Number(r.a_plus),
      a180: r.a_minus === null ? null : Number(r.a_minus),
      b0: r.b_plus === null ? null : Number(r.b_plus),
      b180: r.b_minus === null ? null : Number(r.b_minus),
    });
    byDate.set(day, list);
  }
  const view = byDate.get(surveyedAt) ?? [];
  if (view.length === 0) return jsonError(404, "NO_READING", "Ngày đang xem chưa có số thô đã lưu.");
  const sameAsBaseline = surveyedAt === baselineAt;
  const baseline = byDate.get(baselineAt) ?? [];
  if (!sameAsBaseline && baseline.length === 0) {
    return NextResponse.json({ ok: false, missingBaseline: true, rows: [], previousAt, factor: DEFAULT_PROBE_FACTOR });
  }
  const factor = factorQ.rows[0] ? Number(factorQ.rows[0].value) : DEFAULT_PROBE_FACTOR;
  const rows = buildReportRaw({
    view, baseline, previous: previousAt ? (byDate.get(previousAt) ?? []) : null,
    sameAsBaseline, factor,
  });
  return NextResponse.json({ ok: true, missingBaseline: false, factor, previousAt, rows });
});
