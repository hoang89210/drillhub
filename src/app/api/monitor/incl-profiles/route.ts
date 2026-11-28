import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { requireProjectAccess } from "@/lib/auth/projectAccess";
import { submitInclProfile } from "@/lib/monitor/server";
import type { InclProfileInput, InclProfileRow } from "@/lib/monitor/inclProfile";

export const dynamic = "force-dynamic";

const num = (v: unknown) => v === undefined || v === null || v === "" ? undefined : Number(v);

/** GET: profile by instrument + cycle for the inclinometer dashboard. */
export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  if (!(await requireProjectAccess(s, projectId))) return jsonError(403, "FORBIDDEN_PROJECT", "Không có quyền dự án này.");
  const pool = getPool();
  const instrumentsQ = await pool.query<{ id: string; code: string; location_desc: string | null }>(
    `select id,code,location_desc from monitor.instrument
     where project_id=$1 and type_code='inclinometer' order by code`, [projectId],
  );
  const instruments = instrumentsQ.rows;
  if (instruments.length === 0) {
    return NextResponse.json({ ok: true, instruments: [], cycles: [], readings: [], derived: [] });
  }
  const requestedId = url.searchParams.get("instrumentId") ?? instruments[0].id;
  const instrumentId = instruments.some((i) => i.id === requestedId) ? requestedId : instruments[0].id;
  const cyclesQ = await pool.query<{ id: string; cycle_no: number; surveyed_at: Date }>(
    `select distinct on (c.cycle_no) c.id,c.cycle_no,c.surveyed_at
     from monitor.meas_incl m join monitor.survey_cycle c on c.id=m.cycle_id
     where m.instrument_id=$1 order by c.cycle_no desc,c.surveyed_at desc`, [instrumentId],
  );
  const cycles = cyclesQ.rows.map((c) => ({
    id: c.id, cycleNo: c.cycle_no, surveyedAt: new Date(c.surveyed_at).toISOString().slice(0, 10),
  }));
  const requestedCycle = Number(url.searchParams.get("cycleNo"));
  const cycle = cycles.find((c) => c.cycleNo === requestedCycle) ?? cycles[0];
  if (!cycle) return NextResponse.json({ ok: true, instruments, cycles, instrumentId, readings: [], derived: [] });
  const [readingsQ, derivedQ] = await Promise.all([
    pool.query<{
      depth_m: string; a_plus: string | null; a_minus: string | null;
      b_plus: string | null; b_minus: string | null; status: string;
    }>(
      `select depth_m,a_plus,a_minus,b_plus,b_minus,status from monitor.meas_incl
       where instrument_id=$1 and cycle_id=$2 order by depth_m asc`, [instrumentId, cycle.id],
    ),
    pool.query<{ quantity: string; depth_m: string | null; direction: string | null; value: string; unit: string }>(
      `select quantity,depth_m,direction,value,unit from monitor.derived
       where instrument_id=$1 and cycle_id=$2 and value is not null order by quantity`, [instrumentId, cycle.id],
    ),
  ]);
  return NextResponse.json({
    ok: true, instruments, cycles, instrumentId,
    cycleNo: cycle.cycleNo, surveyedAt: cycle.surveyedAt,
    readings: readingsQ.rows.map((r) => ({
      depthM: Number(r.depth_m), aPlus: num(r.a_plus), aMinus: num(r.a_minus),
      bPlus: num(r.b_plus), bMinus: num(r.b_minus), status: r.status,
    })),
    derived: derivedQ.rows.map((d) => ({
      quantity: d.quantity, depthM: d.depth_m === null ? undefined : Number(d.depth_m),
      direction: d.direction ?? undefined, value: Number(d.value), unit: d.unit,
    })),
  });
});

/** Raw inclinometer profile. `scalePerUnit` must come from the probe calibration, never guessed. */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const instrumentId = String(body.instrumentId ?? "");
  const cycleNo = Number(body.cycleNo);
  const surveyedAt = String(body.surveyedAt ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(instrumentId) ||
    !Number.isInteger(cycleNo) || !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu projectId/điểm/chu kỳ/ngày hợp lệ.");
  }
  const raw = Array.isArray(body.rows) ? body.rows as Array<Record<string, unknown>> : [];
  if (raw.length === 0) return jsonError(400, "NO_ROWS", "Chưa có số đọc theo độ sâu.");
  if (raw.length > 500) return jsonError(413, "TOO_MANY_ROWS", "Tối đa 500 độ sâu mỗi kỳ.");
  const rows: InclProfileRow[] = raw.map((r) => ({
    depthM: Number(r.depthM), aPlus: num(r.aPlus), aMinus: num(r.aMinus),
    bPlus: num(r.bPlus), bMinus: num(r.bMinus),
    status: r.status === "obstructed" || r.status === "not_measured" || r.status === "invalid" ? r.status : "ok",
  }));
  if (rows.some((r) => !Number.isFinite(r.depthM))) return jsonError(400, "BAD_DEPTH", "Độ sâu không hợp lệ.");
  const scale = num(body.scalePerUnit);
  const input: InclProfileInput = {
    projectId, instrumentId, cycleNo, surveyedAt, actor: s.sub, rows,
    ...(scale !== undefined ? { scalePerUnit: scale } : {}),
  };
  const saved = await submitInclProfile(input);
  return NextResponse.json({ ok: true, ...saved, note: scale === undefined
    ? "Đã lưu số đọc thô; chưa tính cực trị vì chưa có hệ số hiệu chuẩn đầu đo." : undefined });
});
