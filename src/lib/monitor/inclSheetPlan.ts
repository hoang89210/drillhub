import { createHash } from "node:crypto";
import type { SqlStatement } from "./importPlan";
import type { InclSheetRow } from "./inclSheet";

export interface InclSheetSave {
  projectId: string;
  instrumentId: string;
  cycleNo: number;
  surveyedAt: string;
  actor: string;
  factor: number;
  partyName?: string;
  machineNo?: string;
  pointCode?: string;
  avgA: number | null;
  avgB: number | null;
  rows: InclSheetRow[];
}

const stmt = (text: string, ...values: unknown[]): SqlStatement => ({ text, values });

function stableId(input: InclSheetSave): string {
  const h = createHash("sha1")
    .update(`${input.projectId}:incl-sheet:${input.instrumentId}:${input.cycleNo}:${input.surveyedAt}`)
    .digest("hex").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** One transaction's worth of SQL: raw profile + the darkened-sheet columns. Batched, not one insert per cell. */
export function buildInclSheetPlan(input: InclSheetSave): { cycleId: string; statements: SqlStatement[]; derivedRows: number } {
  if (input.rows.length === 0) throw new Error("Chưa có dòng nào để lưu.");
  const cycleId = stableId(input);
  const note = [
    input.partyName ? `Đối tác: ${input.partyName}` : "",
    input.machineNo ? `Số máy: ${input.machineNo}` : "",
    input.pointCode ? `Điểm: ${input.pointCode}` : "",
  ].filter(Boolean).join(" | ") || null;
  const statements: SqlStatement[] = [stmt(
    `insert into monitor.survey_cycle (id,project_id,type_code,cycle_no,label,surveyed_at,note,created_by)
     values ($1,$2,'inclinometer',$3,$4,$5,$6,$7)
     on conflict (project_id,type_code,cycle_no,surveyed_at) do update set label=excluded.label, note=excluded.note`,
    cycleId, input.projectId, input.cycleNo, `CK${input.cycleNo}`, input.surveyedAt, note, input.actor,
  )];

  statements.push(stmt(
    `insert into monitor.meas_incl
      (cycle_id,instrument_id,depth_m,a_plus,a_minus,b_plus,b_minus,status,source_ref,created_by)
     select $1, $2, r.depth, r.a0, r.a180, r.b0, r.b180, 'ok', 'acf', $3
       from unnest($4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[])
         as r(depth, a0, a180, b0, b180)
     on conflict (cycle_id, instrument_id, depth_m) do update set
       a_plus=excluded.a_plus, a_minus=excluded.a_minus, b_plus=excluded.b_plus, b_minus=excluded.b_minus,
       source_ref='acf'`,
    cycleId, input.instrumentId, input.actor,
    input.rows.map((r) => r.depth),
    input.rows.map((r) => r.a0),
    input.rows.map((r) => r.a180),
    input.rows.map((r) => r.b0),
    input.rows.map((r) => r.b180),
  ));

  const derived: Array<{ quantity: string; depth: number | null; direction: string | null; value: number; unit: string }> = [];
  for (const r of input.rows) {
    const push = (quantity: string, direction: string | null, value: number | null, unit: string) => {
      if (value === null || !Number.isFinite(value)) return;
      derived.push({ quantity, depth: r.depth, direction, value, unit });
    };
    push("elevation_m", null, r.elevation, "m");
    push("inc_dis_mm", "A", r.incA, "mm");
    push("cum_dis_mm", "A", r.cumA, "mm");
    push("inc_dis_mm", "B", r.incB, "mm");
    push("cum_dis_mm", "B", r.cumB, "mm");
    push("checksum", "A", r.sumA, "1");
    push("checksum", "B", r.sumB, "1");
  }
  derived.push({ quantity: "probe_factor", depth: null, direction: null, value: input.factor, unit: "1" });
  if (input.avgA !== null) derived.push({ quantity: "avg_checksum", depth: null, direction: "A", value: input.avgA, unit: "1" });
  if (input.avgB !== null) derived.push({ quantity: "avg_checksum", depth: null, direction: "B", value: input.avgB, unit: "1" });

  if (derived.length) {
    statements.push(stmt(
      `insert into monitor.derived
        (cycle_id,instrument_id,quantity,depth_m,direction,value,unit,algo_version,computed_at,created_by)
       select $1, $2, r.quantity, r.depth, r.direction, r.value, r.unit, 'acf', now(), $3
         from unnest($4::text[], $5::numeric[], $6::text[], $7::numeric[], $8::text[])
           as r(quantity, depth, direction, value, unit)
       on conflict (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, '')) do update set
         value=excluded.value, unit=excluded.unit, algo_version='acf', computed_at=now()`,
      cycleId, input.instrumentId, input.actor,
      derived.map((d) => d.quantity),
      derived.map((d) => d.depth),
      derived.map((d) => d.direction),
      derived.map((d) => d.value),
      derived.map((d) => d.unit),
    ));
  }

  statements.push(stmt(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'incl_acf','meas_incl',$2,null,$3,now())`,
    input.actor, cycleId, JSON.stringify({
      instrumentId: input.instrumentId, rows: input.rows.length, factor: input.factor, derivedRows: derived.length,
    }),
  ));
  return { cycleId, statements, derivedRows: derived.length };
}
