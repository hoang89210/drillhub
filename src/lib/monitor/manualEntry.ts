import { createHash } from "node:crypto";
import {
  computeCrack, computePositionDeltas, computeSettlement, computeTilt, computeWater,
  type CrackObservation, type DerivedRow, type TiltObservation,
  type WaterObservation,
} from "./calc";
import type { SqlStatement } from "./importPlan";

export interface ManualReading {
  instrumentId: string;
  xM?: number; yM?: number; zM?: number;
  direction?: "X" | "Y" | "A" | "B";
  dUpperMm?: number; dLowerMm?: number; hUpper?: number; hLower?: number;
  depthFromTopM?: number;
  lengthMm?: number; widthMm?: number; elevationM?: number; method?: string;
  note?: string;
  status?: "ok" | "not_measured" | "obstructed" | "invalid";
}

export interface ManualEntryInput {
  projectId: string;
  typeCode: string;
  cycleNo: number;
  surveyedAt: string; // yyyy-mm-dd
  surveyor?: string;
  actor: string;
  readings: ManualReading[];
  pipeTopByInstrument?: Record<string, number>;
  siteDatumByInstrument?: Record<string, number>;
}

const POSITION_TYPES = ["prism", "crane_base", "strut"];
const TILT_TYPES = ["crane_tilt", "kingpost_tilt"];
const CRACK_TYPES = ["crack_gauge", "slab_crack"];
const stmt = (text: string, ...values: unknown[]): SqlStatement => ({ text, values });

export function isManualType(typeCode: string): boolean {
  return [...POSITION_TYPES, "settlement", ...TILT_TYPES, "piezometer", ...CRACK_TYPES].includes(typeCode);
}

function stableCycleId(input: ManualEntryInput): string {
  const h = createHash("sha1")
    .update(`${input.projectId}:${input.typeCode}:${input.cycleNo}:${input.surveyedAt}`)
    .digest("hex").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function addDerived(out: SqlStatement[], rows: DerivedRow[], actor: string): void {
  for (const d of rows) out.push(stmt(
    `insert into monitor.derived
      (cycle_id,instrument_id,quantity,depth_m,direction,value,unit,baseline_cycle_id,previous_cycle_id,algo_version,computed_at,created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'m1',now(),$10)
     on conflict (cycle_id,instrument_id,quantity,coalesce(depth_m,-1),coalesce(direction,'')) do update set
       value=excluded.value, baseline_cycle_id=excluded.baseline_cycle_id,
       previous_cycle_id=excluded.previous_cycle_id, algo_version='m1', computed_at=now()`,
    d.cycleId, d.instrumentId, d.quantity, d.depthM ?? null, d.direction ?? null,
    d.value, d.unit, d.baselineCycleId ?? null, d.previousCycleId ?? null, actor,
  ));
}

/** Build every statement for one manually entered survey cycle, including derived cache. */
export function buildManualEntryPlan(input: ManualEntryInput): { statements: SqlStatement[]; cycleId: string } {
  if (!isManualType(input.typeCode)) {
    throw new Error(`Loại đo ${input.typeCode} chưa hỗ trợ nhập tay (cần file máy đo).`);
  }
  if (input.readings.length === 0) throw new Error("Chưa có số đo nào.");
  const cycleId = stableCycleId(input);
  const statements: SqlStatement[] = [];
  statements.push(stmt(
    `insert into monitor.survey_cycle
      (id,project_id,type_code,cycle_no,label,surveyed_at,surveyor,frequency,note,created_by)
     values ($1,$2,$3,$4,$5,$6,$7,'normal',null,$8)
     on conflict (project_id,type_code,cycle_no,surveyed_at) do update set
       surveyor = excluded.surveyor`,
    cycleId, input.projectId, input.typeCode, input.cycleNo,
    `CK${input.cycleNo}`, input.surveyedAt, input.surveyor ?? null, input.actor,
  ));

  const statusOf = (status = "ok") => status;
  for (const r of input.readings) {
    if (POSITION_TYPES.includes(input.typeCode) || input.typeCode === "settlement") {
      statements.push(stmt(
        `insert into monitor.meas_position
          (cycle_id,instrument_id,x_m,y_m,z_m,status,raw_text,source_ref,created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         on conflict (cycle_id,instrument_id) do update set
           x_m=excluded.x_m,y_m=excluded.y_m,z_m=excluded.z_m,status=excluded.status`,
        cycleId, r.instrumentId, r.xM ?? null, r.yM ?? null, r.zM ?? null,
        statusOf(r.status), r.note ?? null, "manual", input.actor,
      ));
    } else if (TILT_TYPES.includes(input.typeCode)) {
      statements.push(stmt(
        `insert into monitor.meas_tilt
          (cycle_id,instrument_id,direction,d_upper_mm,d_lower_mm,h_upper_m,h_lower_m,status,source_ref,created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         on conflict (cycle_id,instrument_id,direction) do update set
           d_upper_mm=excluded.d_upper_mm,d_lower_mm=excluded.d_lower_mm,
           h_upper_m=excluded.h_upper_m,h_lower_m=excluded.h_lower_m`,
        cycleId, r.instrumentId, r.direction ?? "X", r.dUpperMm ?? null, r.dLowerMm ?? null,
        r.hUpper ?? null, r.hLower ?? null, statusOf(r.status), "manual", input.actor,
      ));
    } else if (input.typeCode === "piezometer") {
      statements.push(stmt(
        `insert into monitor.meas_water (cycle_id,instrument_id,depth_from_top_m,status,source_ref,created_by)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (cycle_id,instrument_id) do update set depth_from_top_m=excluded.depth_from_top_m`,
        cycleId, r.instrumentId, r.depthFromTopM ?? null, statusOf(r.status), "manual", input.actor,
      ));
    } else if (CRACK_TYPES.includes(input.typeCode)) {
      statements.push(stmt(
        `insert into monitor.meas_crack
          (cycle_id,instrument_id,length_mm,width_mm,elevation_m,method,status,source_ref,created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         on conflict (cycle_id,instrument_id) do update set
           length_mm=excluded.length_mm,width_mm=excluded.width_mm`,
        cycleId, r.instrumentId, r.lengthMm ?? null, r.widthMm ?? null, r.elevationM ?? null,
        r.method ?? null, statusOf(r.status), "manual", input.actor,
      ));
    }
  }

  const obs = {
    instrumentId: "", cycleId, surveyedAt: input.surveyedAt, status: "ok" as const,
  };
  const num = (v: number | undefined) => v;
  if (POSITION_TYPES.includes(input.typeCode)) {
    addDerived(statements, computePositionDeltas(input.readings.map((r) => ({
      ...obs, instrumentId: r.instrumentId, status: r.status ?? "ok",
      xM: num(r.xM), yM: num(r.yM), zM: num(r.zM),
    }))), input.actor);
  } else if (input.typeCode === "settlement") {
    const result = computeSettlement(input.readings.map((r) => ({
      ...obs, instrumentId: r.instrumentId, status: r.status ?? "ok", zM: num(r.zM),
    })));
    addDerived(statements, result.rows, input.actor);
    for (const c of result.cycles) statements.push(stmt(
      `insert into monitor.derived_cycle (cycle_id,quantity,value,unit,algo_version,computed_at,created_by)
       values ($1,$2,$3,$4,'m1',now(),$5)
       on conflict (cycle_id,quantity) do update set value=excluded.value,unit=excluded.unit,computed_at=now()`,
      c.cycleId, c.quantity, c.value, c.unit, input.actor,
    ));
  } else if (TILT_TYPES.includes(input.typeCode)) {
    addDerived(statements, computeTilt(input.readings.map((r): TiltObservation => ({
      ...obs, instrumentId: r.instrumentId, status: r.status ?? "ok",
      direction: r.direction ?? "X", dUpperMm: r.dUpperMm, dLowerMm: r.dLowerMm,
      hUpper: r.hUpper, hLower: r.hLower,
    })), {
      heightUnit: input.typeCode === "kingpost_tilt" ? "mm" : "m",
    }), input.actor);
  } else if (input.typeCode === "piezometer") {
    addDerived(statements, computeWater(input.readings.map((r): WaterObservation => ({
      ...obs, instrumentId: r.instrumentId, status: r.status ?? "ok", depthFromTopM: r.depthFromTopM,
    })), input.pipeTopByInstrument ?? {}, input.siteDatumByInstrument ?? {}), input.actor);
  } else if (CRACK_TYPES.includes(input.typeCode)) {
    addDerived(statements, computeCrack(input.readings.map((r): CrackObservation => ({
      ...obs, instrumentId: r.instrumentId, status: r.status ?? "ok",
      lengthMm: r.lengthMm, widthMm: r.widthMm,
    }))), input.actor);
  }

  statements.push(stmt(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'manual_entry','survey_cycle',$2,null,$3,now())`,
    input.actor, cycleId, JSON.stringify({
      typeCode: input.typeCode, cycleNo: input.cycleNo, readings: input.readings.length,
    }),
  ));
  return { statements, cycleId };
}
