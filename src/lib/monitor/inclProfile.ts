import { createHash } from "node:crypto";
import { findInclExtremes, inclExtremeRows, type InclReferenceRow } from "./calc";
import type { SqlStatement } from "./importPlan";

export interface InclProfileRow {
  depthM: number;
  aPlus?: number;
  aMinus?: number;
  bPlus?: number;
  bMinus?: number;
  status?: "ok" | "not_measured" | "obstructed" | "invalid";
}

export interface InclProfileInput {
  projectId: string;
  instrumentId: string;
  cycleNo: number;
  surveyedAt: string;
  actor: string;
  rows: InclProfileRow[];
  /**
   * mm per reading unit, supplied by the client from the probe calibration sheet.
   * Never guessed: without it we only store raw readings (no derived extremes).
   */
  scalePerUnit?: number;
}

const stmt = (text: string, ...values: unknown[]): SqlStatement => ({ text, values });

function stableId(input: InclProfileInput): string {
  const h = createHash("sha1")
    .update(`${input.projectId}:inclinometer:${input.instrumentId}:${input.cycleNo}:${input.surveyedAt}`)
    .digest("hex").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Store a raw inclinometer profile; derive extremes only with an explicit calibration scale. */
export function buildInclProfilePlan(input: InclProfileInput): { cycleId: string; statements: SqlStatement[]; derivedRows: number } {
  if (input.rows.length === 0) throw new Error("Chưa có số đọc theo độ sâu.");
  const cycleId = stableId(input);
  const statements: SqlStatement[] = [];
  statements.push(stmt(
    `insert into monitor.survey_cycle (id,project_id,type_code,cycle_no,label,surveyed_at,created_by)
     values ($1,$2,'inclinometer',$3,$4,$5,$6)
     on conflict (project_id,type_code,cycle_no,surveyed_at) do update set label = excluded.label`,
    cycleId, input.projectId, input.cycleNo, `CK${input.cycleNo}`, input.surveyedAt, input.actor,
  ));

  for (const r of input.rows) {
    statements.push(stmt(
      `insert into monitor.meas_incl
        (cycle_id,instrument_id,depth_m,a_plus,a_minus,b_plus,b_minus,status,source_ref,created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'manual',$9)
       on conflict (cycle_id,instrument_id,depth_m) do update set
         a_plus=excluded.a_plus,a_minus=excluded.a_minus,b_plus=excluded.b_plus,b_minus=excluded.b_minus,
         status=excluded.status`,
      cycleId, input.instrumentId, r.depthM, r.aPlus ?? null, r.aMinus ?? null,
      r.bPlus ?? null, r.bMinus ?? null, r.status ?? "ok", input.actor,
    ));
  }

  let derivedRows = 0;
  if (input.scalePerUnit && Number.isFinite(input.scalePerUnit)) {
    const scale = input.scalePerUnit;
    const refs: InclReferenceRow[] = [];
    for (const r of input.rows) {
      if (r.status && r.status !== "ok") continue;
      if (r.aPlus !== undefined && r.aMinus !== undefined) refs.push({
        instrumentId: input.instrumentId, cycleId, direction: "A",
        valueMm: (r.aPlus - r.aMinus) * scale, depthM: r.depthM,
      });
      if (r.bPlus !== undefined && r.bMinus !== undefined) refs.push({
        instrumentId: input.instrumentId, cycleId, direction: "B",
        valueMm: (r.bPlus - r.bMinus) * scale, depthM: r.depthM,
      });
    }
    for (const d of inclExtremeRows(findInclExtremes(refs))) {
      statements.push(stmt(
        `insert into monitor.derived
          (cycle_id,instrument_id,quantity,depth_m,direction,value,unit,algo_version,computed_at,created_by)
         values ($1,$2,$3,$4,$5,$6,$7,'m1',now(),$8)
         on conflict (cycle_id,instrument_id,quantity,coalesce(depth_m,-1),coalesce(direction,'')) do update set
           value=excluded.value,algo_version='m1',computed_at=now()`,
        cycleId, d.instrumentId, d.quantity, d.depthM ?? null, d.direction ?? null, d.value, d.unit, input.actor,
      ));
      derivedRows += 1;
    }
  }

  statements.push(stmt(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'incl_profile','meas_incl',$2,null,$3,now())`,
    input.actor, cycleId, JSON.stringify({ instrumentId: input.instrumentId, rows: input.rows.length, derivedRows }),
  ));
  return { cycleId, statements, derivedRows };
}
