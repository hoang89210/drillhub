import { createHash, randomUUID } from "node:crypto";
import {
  computeCrack, computePositionDeltas, computeSettlement, computeTilt, computeWater,
  findInclExtremes, type DerivedRow, type PositionObservation, type TiltObservation,
  type WaterObservation, type CrackObservation,
} from "./calc";
import type { WorkbookParseResult, ParsedProfile } from "@/lib/ingest/parseWorkbook";
import type { SheetSummary } from "@/lib/ingest/workbook";
import type { ImportIssue, ParsedCycle } from "@/lib/ingest/profiles/position";

export interface SqlStatement { text: string; values: unknown[] }
export interface ImportContext {
  projectId: string;
  actor: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
  sheets: SheetSummary[];
  content?: Buffer;
}
export interface ImportPlan {
  statements: SqlStatement[];
  summary: {
    rowsTotal: number; rowsOk: number; rowsError: number;
    derivedRows: number; cycleRows: number; issues: ImportIssue[];
  };
}

type CycleKey = { typeCode: string; cycleNo: number; surveyedAt: string };
const ref = (typeCode: string, index: number, cycles: ParsedCycle[]): string =>
  JSON.stringify({ typeCode, index, cycleNo: cycles[index]?.cycleNo, surveyedAt: cycles[index]?.surveyedAt });

const stmt = (text: string, ...values: unknown[]): SqlStatement => ({ text, values });
const statusOf = (status: string) => status === "ok" ? "ok" : status;

/** Build every INSERT/UPSERT needed for one workbook, without touching the DB. */
export function buildImportPlan(parsed: WorkbookParseResult, ctx: ImportContext): ImportPlan {
  const statements: SqlStatement[] = [];
  const cycleKeys = new Map<string, CycleKey>();
  const allIssues: ImportIssue[] = [];
  let rowsTotal = 0, rowsOk = 0, rowsError = 0;

  // Stable per workbook+project so re-importing the same file keeps the same FK id.
const batchId = (() => {
  const h = createHash("sha1").update(`${ctx.projectId}:${ctx.sha256}`).digest("hex").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
})();
  statements.push(stmt(
    `insert into monitor.import_batch
      (id, project_id, filename, content_type, size_bytes, sha256, content, sheets, rows_total, rows_ok, rows_error, errors, status, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'validated',$13)
     on conflict (project_id, sha256) do update set status = 'validated', sheets = excluded.sheets`,
    batchId, ctx.projectId, ctx.filename, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ctx.sizeBytes, ctx.sha256, ctx.content ?? null, JSON.stringify(ctx.sheets), 0, 0, 0,
    "[]", ctx.actor,
  ));

  for (const profile of parsed.profiles) {
    const typeCode = profile.typeCode;
    rowsTotal += profile.rowsTotal; rowsOk += profile.rowsOk; rowsError += profile.rowsError;
    allIssues.push(...profile.issues);

    for (const i of profile.instruments) {
      statements.push(stmt(
        `insert into monitor.instrument
          (id, project_id, type_code, code, group_code, location_desc, x, y, z, crs,
           pipe_top_elevation_m, site_datum_offset_m, height_m, status, meta, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'active','{}'::jsonb,$14)
         on conflict (project_id, code) do update set
           group_code = coalesce(excluded.group_code, monitor.instrument.group_code),
           location_desc = coalesce(excluded.location_desc, monitor.instrument.location_desc),
           x = coalesce(excluded.x, monitor.instrument.x),
           y = coalesce(excluded.y, monitor.instrument.y),
           z = coalesce(excluded.z, monitor.instrument.z),
           crs = coalesce(excluded.crs, monitor.instrument.crs),
           pipe_top_elevation_m = coalesce(excluded.pipe_top_elevation_m, monitor.instrument.pipe_top_elevation_m),
           site_datum_offset_m = coalesce(excluded.site_datum_offset_m, monitor.instrument.site_datum_offset_m),
           height_m = coalesce(excluded.height_m, monitor.instrument.height_m)`,
        randomUUID(), ctx.projectId, typeCode, i.code, i.groupCode ?? null, i.locationDesc ?? null,
        i.xM ?? null, i.yM ?? null, i.zM ?? null, i.crs,
        i.pipeTopElevationM ?? null, i.siteDatumOffsetM ?? null, i.heightM ?? null, ctx.actor,
      ));
    }
    if ("controlPoints" in profile) {
      for (const cp of profile.controlPoints) {
        statements.push(stmt(
          `insert into monitor.control_point (id,project_id,code,kind,x,y,z,crs,elevation_datum,status,created_by)
           values ($1,$2,$3,'benchmark',$4,$5,$6,$7,'national','active',$8)
           on conflict (project_id,code) do update set x=excluded.x,y=excluded.y,z=excluded.z`,
          randomUUID(), ctx.projectId, cp.code, cp.xM, cp.yM, cp.zM, cp.crs, ctx.actor,
        ));
      }
    }
    for (const t of profile.thresholds) {
      statements.push(stmt(
        `insert into monitor.threshold_set
          (id,project_id,type_code,quantity,unit,basis,comparison,level1,level2,level3,valid_from,condition,source,note,created_by)
         select $1,$2,$3,$4,$5,'baseline','abs',$6,$7,$8,$9,'{}'::jsonb,$10,null,$11
         where not exists (
           select 1 from monitor.threshold_set s
           where s.project_id=$2 and s.type_code=$3 and s.quantity=$4 and s.source=$10)`,
        randomUUID(), ctx.projectId, typeCode, t.quantity, t.unit, t.level1 ?? null, t.level2 ?? null,
        t.level3 ?? null, "1970-01-01T00:00:00Z", t.source, ctx.actor,
      ));
    }
    for (const c of profile.cycles) {
      cycleKeys.set(ref(typeCode, c.index, profile.cycles), { typeCode, cycleNo: c.cycleNo, surveyedAt: c.surveyedAt });
      statements.push(stmt(
        `insert into monitor.survey_cycle
          (id,project_id,type_code,cycle_no,label,surveyed_at,frequency,note,import_batch_id,created_by)
         values ($1,$2,$3,$4,$5,$6,'normal',null,$7,$8)
         on conflict (project_id,type_code,cycle_no,surveyed_at) do update set
           label = excluded.label, import_batch_id = excluded.import_batch_id`,
        randomUUID(), ctx.projectId, typeCode, c.cycleNo, c.label, c.surveyedAt, batchId, ctx.actor,
      ));
    }
    appendReadings(statements, profile, ctx, batchId);
  }

  // Derived cache is rebuilt from raw readings in the SAME transaction (see buildDerivedPlan).
  const derived = buildDerivedPlan(parsed, ctx, cycleKeys);
  statements.push(...derived.statements);
  statements.push(stmt(
    `update monitor.import_batch set status='imported', rows_total=$2, rows_ok=$3, rows_error=$4, errors=$5 where id=$1`,
    batchId, rowsTotal, rowsOk, rowsError, JSON.stringify(allIssues),
  ));
  statements.push(stmt(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'import','import_batch',$2,null,$3,now())`,
    ctx.actor, batchId, JSON.stringify({ rowsTotal, rowsOk, rowsError, derivedRows: derived.derivedRows }),
  ));
  return {
    statements,
    summary: { rowsTotal, rowsOk, rowsError, derivedRows: derived.derivedRows, cycleRows: derived.cycleRows, issues: allIssues },
  };
}

function cycleSubquery(projectId: string, key: CycleKey | undefined): { text: string; values: unknown[] } {
  if (!key) return { text: "null", values: [] };
  return {
    text: `(select id from monitor.survey_cycle where project_id=$P and type_code=$T and cycle_no=$N and surveyed_at=$D)`,
    values: [projectId, key.typeCode, key.cycleNo, key.surveyedAt],
  };
}

/** Replace $P/$T/$N/$D placeholders with sequential parameters, preserving other $n params. */
function expand(sql: string, base: unknown[], ...subqueries: Array<{ text: string; values: unknown[] }>): SqlStatement {
  let text = sql;
  const values: unknown[] = [...base];
  for (const sub of subqueries) {
    const next = values.length;
    const mapping: Record<string, number> = { P: next + 1, T: next + 2, N: next + 3, D: next + 4 };
    const subText = sub.text === "null" ? "null"
      : sub.text.replace("$P", `$${mapping.P}`).replace("$T", `$${mapping.T}`)
        .replace("$N", `$${mapping.N}`).replace("$D", `$${mapping.D}`);
    text = text.replace("$C", subText);
    if (sub.text !== "null") values.push(...sub.values);
  }
  return { text, values };
}

function expandInstrument(sql: string, base: unknown[], projectId: string, code: string): SqlStatement {
  let text = sql;
  const values = [...base];
  // site_note also uses $P directly; bind it only when present.
  if (text.includes("$P")) {
    const n = values.length + 1;
    text = text.replace("$P", `$${n}`);
    values.push(projectId);
  }
  // $I is a scalar subquery, not a bare value — the row is found by natural key.
  const p = values.length + 1;
  const c = values.length + 2;
  text = text.replace("$I", `(select id from monitor.instrument where project_id=$${p} and code=$${c})`);
  values.push(projectId, code);
  return { text, values };
}

function appendReadings(out: SqlStatement[], profile: ParsedProfile, ctx: ImportContext, batchId: string): void {
  const projectId = ctx.projectId;
  const cycleOf = (index: number) => profile.cycles[index];
  const cyc = (index: number) => {
    const c = cycleOf(index);
    return c ? cycleSubquery(projectId, { typeCode: profile.typeCode, cycleNo: c.cycleNo, surveyedAt: c.surveyedAt }) : { text: "null", values: [] };
  };

  if (profile.profile === "position") {
    for (const r of profile.readings) {
      const q = expand(
        `insert into monitor.meas_position (cycle_id,instrument_id,x_m,y_m,z_m,instrument_cycle_no,status,raw_text,source_ref,import_batch_id,created_by)
         values ($C,$I,$1,$2,$3,null,$4,$5,$6,$7,$8)
         on conflict (cycle_id,instrument_id) do update set x_m=excluded.x_m,y_m=excluded.y_m,z_m=excluded.z_m,status=excluded.status`,
        [r.xM ?? null, r.yM ?? null, r.zM ?? null, statusOf(r.status), r.rawText ?? null, r.sourceRef, batchId, ctx.actor],
        cyc(r.cycleIndex),
      );
      out.push(expandInstrument(q.text, q.values, projectId, r.instrumentCode));
      if (r.status === "obstructed" || r.status === "not_measured") {
        out.push(expandInstrument(
          `insert into monitor.site_note (project_id,instrument_id,cycle_id,kind,text,noted_at,import_batch_id,created_by)
           values ($P,$I,$C,'obstructed',$1,now(),$2,$3)`,
          [r.note ?? "Không tiếp cận", batchId, ctx.actor], projectId, r.instrumentCode,
        ));
        const note = out[out.length - 1];
        const withCycle = expand(note.text, note.values, cyc(r.cycleIndex));
        out[out.length - 1] = withCycle;
      }
    }
  }

  if (profile.profile === "settlement") {
    for (const r of profile.readings) {
      const q = expand(
        `insert into monitor.meas_position (cycle_id,instrument_id,x_m,y_m,z_m,status,raw_text,source_ref,import_batch_id,created_by)
         values ($C,$I,null,null,$1,$2,$3,$4,$5,$6)
         on conflict (cycle_id,instrument_id) do update set z_m=excluded.z_m,status=excluded.status`,
        [r.zM ?? null, statusOf(r.status), r.note ?? null, r.sourceRef, batchId, ctx.actor], cyc(r.cycleIndex),
      );
      out.push(expandInstrument(q.text, q.values, projectId, r.instrumentCode));
    }
  }

  if (profile.profile === "tilt_pair") {
    for (const r of profile.readings) {
      const q = expand(
        `insert into monitor.meas_tilt
          (cycle_id,instrument_id,direction,d_upper_mm,d_lower_mm,h_upper_m,h_lower_m,status,raw_text,source_ref,import_batch_id,created_by)
         values ($C,$I,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         on conflict (cycle_id,instrument_id,direction) do update set
           d_upper_mm=excluded.d_upper_mm,d_lower_mm=excluded.d_lower_mm,h_upper_m=excluded.h_upper_m,h_lower_m=excluded.h_lower_m`,
        [r.direction, r.dUpperMm ?? null, r.dLowerMm ?? null, r.hUpper ?? null, r.hLower ?? null,
          statusOf(r.status), r.rawText ?? null, r.sourceRef, batchId, ctx.actor],
        cyc(r.cycleIndex),
      );
      out.push(expandInstrument(q.text, q.values, projectId, r.instrumentCode));
    }
  }

  if (profile.profile === "water") {
    for (const r of profile.readings) {
      const q = expand(
        `insert into monitor.meas_water (cycle_id,instrument_id,depth_from_top_m,status,raw_text,source_ref,import_batch_id,created_by)
         values ($C,$I,$1,$2,null,$3,$4,$5)
         on conflict (cycle_id,instrument_id) do update set depth_from_top_m=excluded.depth_from_top_m,status=excluded.status`,
        [r.depthFromTopM ?? null, statusOf(r.status), r.sourceRef, batchId, ctx.actor], cyc(r.cycleIndex),
      );
      out.push(expandInstrument(q.text, q.values, projectId, r.instrumentCode));
    }
  }

  if (profile.profile === "crack") {
    for (const r of profile.readings) {
      const q = expand(
        `insert into monitor.meas_crack
          (cycle_id,instrument_id,length_mm,width_mm,elevation_m,method,status,raw_text,source_ref,import_batch_id,created_by)
         values ($C,$I,$1,$2,$3,$4,$5,$6,$7,$8,$9)
         on conflict (cycle_id,instrument_id) do update set length_mm=excluded.length_mm,width_mm=excluded.width_mm`,
        [r.lengthMm ?? null, r.widthMm ?? null, r.elevationM ?? null, r.method ?? null,
          statusOf(r.status), r.note ?? null, r.sourceRef, batchId, ctx.actor],
        cyc(r.cycleIndex),
      );
      out.push(expandInstrument(q.text, q.values, projectId, r.instrumentCode));
    }
  }

  if (profile.profile === "incl_summary") {
    for (const r of profile.readings) {
      const values: Array<[string, number | undefined]> = [
        ["max_a_base", r.dispABaseMm], ["depth_a_base", r.depthABaseM],
        ["max_b_base", r.dispBBaseMm], ["depth_b_base", r.depthBBaseM],
        ["max_a_prev", r.dispAPrevMm], ["depth_a_prev", r.depthAPrevM],
        ["max_b_prev", r.dispBPrevMm], ["depth_b_prev", r.depthBPrevM],
      ];
      for (const [quantity, value] of values) {
        if (value === undefined) continue;
        const q = expand(
          `insert into monitor.reference_value
            (project_id,cycle_id,instrument_id,quantity,value,unit,instrument_cycle_no,source_ref,created_by)
           values ($P,$C,$I,$1,$2,'mm',$3,$4,$5)
           on conflict (cycle_id,instrument_id,quantity,coalesce(depth_m,-1),coalesce(direction,'')) do nothing`,
          [quantity, value, r.instrumentCycleNo ?? null, r.sourceRef, ctx.actor], cyc(r.cycleIndex),
        );
        out.push(expandInstrument(q.text, q.values, projectId, r.instrumentCode));
      }
    }
  }
}

function buildDerivedPlan(parsed: WorkbookParseResult, ctx: ImportContext, cycleKeys: Map<string, CycleKey>) {
  const statements: SqlStatement[] = [];
  const derived: DerivedRow[] = [];
  const cycleDerived: Array<{ key: string; quantity: string; value: number; unit: string }> = [];

  const pushCycle = (key: string, quantity: string, value: number, unit: string) =>
    cycleDerived.push({ key, quantity, value, unit });

  for (const profile of parsed.profiles) {
    const typeCode = profile.typeCode;
    const cycles = profile.cycles;
    const keyFor = (index: number) => ref(typeCode, index, cycles);
    const dateOf = (index: number) => cycles[index]?.surveyedAt ?? "1970-01-01";

    if (profile.profile === "position" && typeCode !== "settlement") {
      const obs: PositionObservation[] = profile.readings.map((r) => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, xM: r.xM, yM: r.yM, zM: r.zM,
      }));
      derived.push(...computePositionDeltas(obs));
    }
    if (profile.profile === "settlement") {
      const obs: PositionObservation[] = profile.readings.map((r) => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, zM: r.zM,
      }));
      const result = computeSettlement(obs);
      derived.push(...result.rows);
      for (const c of result.cycles) {
        const idx = cycles.findIndex((x) => keyFor(x.index) === c.cycleId);
        if (idx >= 0) pushCycle(keyFor(idx), c.quantity, c.value, c.unit);
      }
    }
    if (profile.profile === "tilt_pair") {
      const obs: TiltObservation[] = profile.readings.map((r) => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, direction: r.direction, dUpperMm: r.dUpperMm, dLowerMm: r.dLowerMm,
        hUpper: r.hUpper, hLower: r.hLower,
      }));
      derived.push(...computeTilt(obs, {
        heightUnit: profile.heightUnit,
        limitRatio: typeCode === "kingpost_tilt" ? 1 / 150 : 0.01,
      }));
    }
    if (profile.profile === "water") {
      const obs: WaterObservation[] = profile.readings.map((r) => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex), status: r.status,
        depthFromTopM: r.depthFromTopM,
      }));
      const tops: Record<string, number> = {};
      const offsets: Record<string, number> = {};
      for (const i of profile.instruments) {
        if (i.pipeTopElevationM !== undefined) tops[i.code] = i.pipeTopElevationM;
        if (i.siteDatumOffsetM !== undefined) offsets[i.code] = i.siteDatumOffsetM;
      }
      derived.push(...computeWater(obs, tops, offsets));
    }
    if (profile.profile === "crack") {
      const obs: CrackObservation[] = profile.readings.map((r) => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex), status: r.status,
        lengthMm: r.lengthMm, widthMm: r.widthMm,
      }));
      derived.push(...computeCrack(obs));
    }
    if (profile.profile === "incl_summary") {
      const ext = findInclExtremes(profile.readings.flatMap((r) => ["A", "B"].map((dir) => {
        const quantity = dir === "A" ? "dispABaseMm" : "dispBBaseMm";
        const depthKey = dir === "A" ? "depthABaseM" : "depthBBaseM";
        const value = (r as unknown as Record<string, number | undefined>)[quantity];
        const depth = (r as unknown as Record<string, number | undefined>)[depthKey];
        return {
          instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex),
          direction: dir as "A" | "B", valueMm: value ?? 0, depthM: depth ?? 0,
          instrumentCycleNo: r.instrumentCycleNo,
        };
      })).filter((x) => x.valueMm !== 0));
      derived.push(...ext.map((e) => ({
        instrumentId: e.instrumentId, cycleId: e.cycleId,
        quantity: e.direction === "max" ? "max_disp_abs_mm" : `max_disp_${e.direction.toLowerCase()}_mm`,
        value: e.valueMm, unit: "mm", depthM: e.depthM, direction: e.direction,
      })));
    }
  }

  for (const d of derived) {
    let key: CycleKey | undefined;
    try { key = cycleKeys.get(d.cycleId); } catch { key = undefined; }
    if (!key) continue;
    const cyc = cycleSubquery(ctx.projectId, key);
    const baseKey = d.baselineCycleId ? cycleKeys.get(d.baselineCycleId) : undefined;
    const prevKey = d.previousCycleId ? cycleKeys.get(d.previousCycleId) : undefined;
    if (d.baselineCycleId && !baseKey) continue;
    if (d.previousCycleId && !prevKey) continue;
    const base = cycleSubquery(ctx.projectId, baseKey);
    const prev = cycleSubquery(ctx.projectId, prevKey);
    const q = expand(
      `insert into monitor.derived
        (cycle_id,instrument_id,quantity,depth_m,direction,value,unit,baseline_cycle_id,previous_cycle_id,algo_version,computed_at,created_by)
       values ($C,$I,$1,$2,$3,$4,$5,$B,$V,'m1',now(),$6)
       on conflict (cycle_id,instrument_id,quantity,coalesce(depth_m,-1),coalesce(direction,'')) do update set
         value=excluded.value, baseline_cycle_id=excluded.baseline_cycle_id,
         previous_cycle_id=excluded.previous_cycle_id, algo_version='m1', computed_at=now()`,
      [d.quantity, d.depthM ?? null, d.direction ?? null, d.value, d.unit, ctx.actor],
      cyc,
    );
    let text = q.text;
    const values = [...q.values];
    for (const [placeholder, sub] of [["$B", base], ["$V", prev]] as const) {
      const n = values.length;
      const map = { P: n + 1, T: n + 2, N: n + 3, D: n + 4 };
      text = text.replace(placeholder, sub.text === "null" ? "null"
        : `(select id from monitor.survey_cycle where project_id=$${map.P} and type_code=$${map.T} and cycle_no=$${map.N} and surveyed_at=$${map.D})`);
      if (sub.text !== "null") values.push(...sub.values);
    }
    statements.push(expandInstrument(text, values, ctx.projectId, d.instrumentId));
  }

  for (const c of cycleDerived) {
    let key: CycleKey | undefined;
    try { key = cycleKeys.get(c.key); } catch { key = undefined; }
    if (!key) continue;
    const q = expand(
      `insert into monitor.derived_cycle (cycle_id,quantity,value,unit,algo_version,computed_at,created_by)
       values ($C,$1,$2,$3,'m1',now(),$4)
       on conflict (cycle_id,quantity) do update set value=excluded.value, unit=excluded.unit, computed_at=now()`,
      [c.quantity, c.value, c.unit, ctx.actor], cycleSubquery(ctx.projectId, key),
    );
    statements.push(q);
  }
  return { statements, derivedRows: derived.length, cycleRows: cycleDerived.length };
}
