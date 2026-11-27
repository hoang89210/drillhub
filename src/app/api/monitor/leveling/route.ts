import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

const num = (v: unknown) => v === undefined || v === null || v === "" ? null : Number(v);
const idFor = (projectId: string, cycleNo: number, surveyedAt: string) => {
  const h = createHash("sha1").update(`${projectId}:leveling:${cycleNo}:${surveyedAt}`).digest("hex").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** HHMAPS output: levelling observations + adjusted benchmark elevations (F-23). */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const cycleNo = Number(body.cycleNo);
  const surveyedAt = String(body.surveyedAt ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !Number.isInteger(cycleNo) || !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu projectId/chu kỳ/ngày hợp lệ.");
  }
  const obs = Array.isArray(body.observations) ? body.observations as Array<Record<string, unknown>> : [];
  const points = Array.isArray(body.controlPoints) ? body.controlPoints as Array<Record<string, unknown>> : [];
  if (obs.length === 0 && points.length === 0) return jsonError(400, "NO_DATA", "Không có trị đo hay mốc bình sai.");

  const client = await getPool().connect();
  const cycleId = idFor(projectId, cycleNo, surveyedAt);
  try {
    await client.query("begin");
    await client.query(
      `insert into monitor.survey_cycle (id,project_id,type_code,cycle_no,label,surveyed_at,created_by)
       values ($1,$2,'leveling',$3,$4,$5,$6)
       on conflict (project_id,type_code,cycle_no,surveyed_at) do update set label=excluded.label`,
      [cycleId, projectId, cycleNo, `CK${cycleNo}`, surveyedAt, s.sub],
    );
    for (const o of obs) {
      await client.query(
        `insert into monitor.leveling_obs (cycle_id,from_point,to_point,dh_m,stations,adjusted_dh_m,created_by)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (cycle_id,from_point,to_point) do update set
           dh_m=excluded.dh_m,stations=excluded.stations,adjusted_dh_m=excluded.adjusted_dh_m`,
        [cycleId, String(o.from ?? ""), String(o.to ?? ""), num(o.dhM), num(o.stations), num(o.adjustedDhM), s.sub],
      );
    }
    for (const p of points) {
      const code = String(p.code ?? "");
      const found = await client.query<{ id: string }>(
        "select id from monitor.control_point where project_id=$1 and code=$2", [projectId, code],
      );
      if (found.rows[0]) await client.query(
        `insert into monitor.control_point_value (cycle_id,control_point_id,z_adjusted_m,deviation_mm,stable,created_by)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (cycle_id,control_point_id) do update set
           z_adjusted_m=excluded.z_adjusted_m,deviation_mm=excluded.deviation_mm,stable=excluded.stable`,
        [cycleId, found.rows[0].id, num(p.zAdjustedM), num(p.deviationMm), p.stable === true, s.sub],
      );
    }
    await client.query(
      `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
       values ($1,'leveling','leveling_obs',$2,null,$3,now())`,
      [s.sub, cycleId, JSON.stringify({ observations: obs.length, controlPoints: points.length })],
    );
    await client.query("commit");
    return NextResponse.json({ ok: true, cycleId, observations: obs.length, controlPoints: points.length });
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
});
