import { createHash } from "node:crypto";
import {
  computeCrack, computePositionDeltas, computeSettlement, computeTilt, computeWater,
  findInclExtremes, type DerivedRow, type PositionObservation, type TiltObservation,
  type WaterObservation, type CrackObservation,
} from "./calc";
import type { WorkbookParseResult, ParsedProfile } from "@/lib/ingest/parseWorkbook";
import type { SheetSummary } from "@/lib/ingest/workbook";
import type { ImportIssue, ParsedCycle, ParsedInstrument, ParsedThreshold, ParsedControlPoint } from "@/lib/ingest/profiles/position";
import { IMPORT_STATEMENT_BUDGET, ImportPlanError, chunk, lastBy } from "./batchSql";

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

export { IMPORT_STATEMENT_BUDGET, ImportPlanError };

type CycleKey = { typeCode: string; cycleNo: number; surveyedAt: string };
const ref = (typeCode: string, index: number, cycles: ParsedCycle[]): string =>
  JSON.stringify({ typeCode, index, cycleNo: cycles[index]?.cycleNo, surveyedAt: cycles[index]?.surveyedAt });

const stmt = (text: string, ...values: unknown[]): SqlStatement => ({ text, values });
const statusOf = (status: string) => status === "ok" ? "ok" : status;
const n = (v: number | undefined | null): number | null => v === undefined || v === null ? null : v;
const t = (v: string | undefined | null): string | null => v ? v : null;

/** Refuse a plan that would round-trip once per derived row. Called before any write. */
export function validateImportPlan(plan: ImportPlan): void {
  const derivedWrites = plan.statements.filter((s) => /insert into monitor\.derived\b/.test(s.text) && !s.text.includes("derived_cycle"));
  if (plan.summary.derivedRows > IMPORT_STATEMENT_BUDGET && derivedWrites.length >= plan.summary.derivedRows) {
    throw new ImportPlanError(
      "IMPORT_ROW_BY_ROW",
      `Validation dừng: ${plan.summary.derivedRows} dòng tính sẽ thành ${derivedWrites.length} câu SQL. Không ghi để tránh timeout trên Vercel.`,
    );
  }
  if (plan.statements.length > IMPORT_STATEMENT_BUDGET) {
    throw new ImportPlanError(
      "IMPORT_TOO_MANY_STATEMENTS",
      `Validation dừng: workbook sinh ${plan.statements.length} câu SQL, vượt ngân sách ${IMPORT_STATEMENT_BUDGET}. Không ghi để tránh timeout trên Vercel.`,
    );
  }
}

/** Build every INSERT/UPSERT needed for one workbook, without touching the DB. */
export function buildImportPlan(parsed: WorkbookParseResult, ctx: ImportContext): ImportPlan {
  const statements: SqlStatement[] = [];
  const cycleKeys = new Map<string, CycleKey>();
  const allIssues: ImportIssue[] = [];
  let rowsTotal = 0, rowsOk = 0, rowsError = 0;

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
    statements.push(...batchInstruments(profile.instruments, ctx, typeCode));
    if ("controlPoints" in profile) statements.push(...batchControlPoints(profile.controlPoints, ctx));
    statements.push(...batchThresholds(profile.thresholds, ctx, typeCode));
    for (const c of profile.cycles) {
      cycleKeys.set(ref(typeCode, c.index, profile.cycles), { typeCode, cycleNo: c.cycleNo, surveyedAt: c.surveyedAt });
    }
    statements.push(...batchCycles(profile.cycles, ctx, typeCode, batchId));
    appendReadings(statements, profile, ctx, batchId);
  }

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
  const plan: ImportPlan = {
    statements,
    summary: { rowsTotal, rowsOk, rowsError, derivedRows: derived.derivedRows, cycleRows: derived.cycleRows, issues: allIssues },
  };
  validateImportPlan(plan);
  return plan;
}

function batchInstruments(rows: ParsedInstrument[], ctx: ImportContext, typeCode: string): SqlStatement[] {
  return chunk(lastBy(rows, (r) => r.code)).map((part) => stmt(
    `insert into monitor.instrument
      (id, project_id, type_code, code, group_code, location_desc, x, y, z, crs,
       pipe_top_elevation_m, site_datum_offset_m, height_m, status, meta, created_by)
     select gen_random_uuid(), $1, $2, r.code, r.group_code, r.location_desc, r.x, r.y, r.z, r.crs,
            r.pipe_top, r.site_offset, r.height, 'active', '{}'::jsonb, $3
       from unnest($4::text[], $5::text[], $6::text[], $7::numeric[], $8::numeric[], $9::numeric[], $10::text[], $11::numeric[], $12::numeric[], $13::numeric[])
         as r(code, group_code, location_desc, x, y, z, crs, pipe_top, site_offset, height)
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
    ctx.projectId, typeCode, ctx.actor,
    part.map((r) => r.code),
    part.map((r) => t(r.groupCode)),
    part.map((r) => t(r.locationDesc)),
    part.map((r) => n(r.xM)),
    part.map((r) => n(r.yM)),
    part.map((r) => n(r.zM)),
    part.map((r) => r.crs),
    part.map((r) => n(r.pipeTopElevationM)),
    part.map((r) => n(r.siteDatumOffsetM)),
    part.map((r) => n(r.heightM)),
  ));
}

function batchControlPoints(rows: ParsedControlPoint[], ctx: ImportContext): SqlStatement[] {
  return chunk(lastBy(rows, (r) => r.code)).map((part) => stmt(
    `insert into monitor.control_point (id,project_id,code,kind,x,y,z,crs,elevation_datum,status,created_by)
     select gen_random_uuid(), $1, r.code, 'benchmark', r.x, r.y, r.z, r.crs, 'national', 'active', $2
       from unnest($3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::text[])
         as r(code, x, y, z, crs)
     on conflict (project_id, code) do update set x=excluded.x, y=excluded.y, z=excluded.z`,
    ctx.projectId, ctx.actor,
    part.map((r) => r.code), part.map((r) => r.xM), part.map((r) => r.yM), part.map((r) => r.zM), part.map((r) => r.crs),
  ));
}

function batchThresholds(rows: ParsedThreshold[], ctx: ImportContext, typeCode: string): SqlStatement[] {
  return chunk(lastBy(rows, (r) => `${r.quantity}|${r.source}`)).map((part) => stmt(
    `insert into monitor.threshold_set
      (id,project_id,type_code,quantity,unit,basis,comparison,level1,level2,level3,valid_from,condition,source,note,created_by)
     select gen_random_uuid(), $1, $2, r.quantity, r.unit, 'baseline', 'abs', r.level1, r.level2, r.level3,
            '1970-01-01T00:00:00Z'::timestamptz, '{}'::jsonb, r.source, null, $3
       from unnest($4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::numeric[], $9::text[])
         as r(quantity, unit, level1, level2, level3, source)
      where not exists (
        select 1 from monitor.threshold_set s
         where s.project_id=$1 and s.type_code=$2 and s.quantity=r.quantity and s.source=r.source)`,
    ctx.projectId, typeCode, ctx.actor,
    part.map((r) => r.quantity), part.map((r) => r.unit),
    part.map((r) => n(r.level1)), part.map((r) => n(r.level2)), part.map((r) => n(r.level3)),
    part.map((r) => r.source),
  ));
}

function batchCycles(rows: ParsedCycle[], ctx: ImportContext, typeCode: string, batchId: string): SqlStatement[] {
  return chunk(lastBy(rows, (r) => `${r.cycleNo}|${r.surveyedAt}`)).map((part) => stmt(
    `insert into monitor.survey_cycle
      (id,project_id,type_code,cycle_no,label,surveyed_at,frequency,note,import_batch_id,created_by)
     select gen_random_uuid(), $1, $2, r.cycle_no, r.label, r.surveyed_at::timestamptz, 'normal', null, $3, $4
       from unnest($5::int[], $6::text[], $7::text[]) as r(cycle_no, label, surveyed_at)
     on conflict (project_id, type_code, cycle_no, surveyed_at) do update set
       label = excluded.label, import_batch_id = excluded.import_batch_id`,
    ctx.projectId, typeCode, batchId, ctx.actor,
    part.map((r) => r.cycleNo), part.map((r) => r.label), part.map((r) => r.surveyedAt),
  ));
}

interface NoteRow { code: string; cycleIndex: number; note: string }

function appendReadings(out: SqlStatement[], profile: ParsedProfile, ctx: ImportContext, batchId: string): void {
  const projectId = ctx.projectId;
  const typeCode = profile.typeCode;
  const cycleOf = (index: number) => profile.cycles[index];
  const notes: NoteRow[] = [];

  if (profile.profile === "position" || profile.profile === "settlement") {
    const rows = lastBy(profile.readings.map((r) => ({
      cycleIndex: r.cycleIndex,
      instrumentCode: r.instrumentCode,
      xM: "xM" in r ? r.xM : undefined,
      yM: "yM" in r ? r.yM : undefined,
      zM: r.zM,
      status: r.status,
      rawText: "rawText" in r ? r.rawText : r.note,
      note: r.note,
      sourceRef: r.sourceRef,
    })), (r) => `${r.cycleIndex}|${r.instrumentCode}`);
    for (const part of chunk(rows)) {
      out.push(stmt(
        `insert into monitor.meas_position
          (cycle_id,instrument_id,x_m,y_m,z_m,instrument_cycle_no,status,raw_text,source_ref,import_batch_id,created_by)
         select
           (select id from monitor.survey_cycle where project_id=$1 and type_code=$2 and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
           (select id from monitor.instrument where project_id=$1 and code=r.code),
           r.x_m, r.y_m, r.z_m, null, r.status, r.raw_text, r.source_ref, $3, $4
           from unnest($5::int[], $6::text[], $7::text[], $8::numeric[], $9::numeric[], $10::numeric[], $11::text[], $12::text[], $13::text[])
             as r(cycle_no, surveyed_at, code, x_m, y_m, z_m, status, raw_text, source_ref)
         on conflict (cycle_id, instrument_id) do update set
           x_m=excluded.x_m, y_m=excluded.y_m, z_m=excluded.z_m, status=excluded.status, raw_text=excluded.raw_text`,
        projectId, typeCode, batchId, ctx.actor,
        part.map((r) => cycleOf(r.cycleIndex)?.cycleNo ?? 0),
        part.map((r) => cycleOf(r.cycleIndex)?.surveyedAt ?? "1970-01-01"),
        part.map((r) => r.instrumentCode),
        part.map((r) => n(r.xM)),
        part.map((r) => n(r.yM)),
        part.map((r) => n(r.zM)),
        part.map((r) => statusOf(r.status)),
        part.map((r) => t(r.rawText)),
        part.map((r) => r.sourceRef),
      ));
    }
    for (const r of profile.readings) {
      if (r.status === "obstructed" || r.status === "not_measured") {
        notes.push({ code: r.instrumentCode, cycleIndex: r.cycleIndex, note: r.note ?? "Không tiếp cận" });
      }
    }
  }

  if (profile.profile === "tilt_pair") {
    const rows = lastBy(profile.readings, (r) => `${r.cycleIndex}|${r.instrumentCode}|${r.direction}`);
    for (const part of chunk(rows)) {
      out.push(stmt(
        `insert into monitor.meas_tilt
          (cycle_id,instrument_id,direction,d_upper_mm,d_lower_mm,h_upper_m,h_lower_m,status,raw_text,source_ref,import_batch_id,created_by)
         select
           (select id from monitor.survey_cycle where project_id=$1 and type_code=$2 and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
           (select id from monitor.instrument where project_id=$1 and code=r.code),
           r.direction, r.d_upper, r.d_lower, r.h_upper, r.h_lower, r.status, r.raw_text, r.source_ref, $3, $4
           from unnest($5::int[], $6::text[], $7::text[], $8::text[], $9::numeric[], $10::numeric[], $11::numeric[], $12::numeric[], $13::text[], $14::text[], $15::text[])
             as r(cycle_no, surveyed_at, code, direction, d_upper, d_lower, h_upper, h_lower, status, raw_text, source_ref)
         on conflict (cycle_id, instrument_id, direction) do update set
           d_upper_mm=excluded.d_upper_mm, d_lower_mm=excluded.d_lower_mm,
           h_upper_m=excluded.h_upper_m, h_lower_m=excluded.h_lower_m, status=excluded.status`,
        projectId, typeCode, batchId, ctx.actor,
        part.map((r) => cycleOf(r.cycleIndex)?.cycleNo ?? 0),
        part.map((r) => cycleOf(r.cycleIndex)?.surveyedAt ?? "1970-01-01"),
        part.map((r) => r.instrumentCode),
        part.map((r) => r.direction),
        part.map((r) => n(r.dUpperMm)),
        part.map((r) => n(r.dLowerMm)),
        part.map((r) => n(r.hUpper)),
        part.map((r) => n(r.hLower)),
        part.map((r) => statusOf(r.status)),
        part.map((r) => t(r.rawText)),
        part.map((r) => r.sourceRef),
      ));
    }
  }

  if (profile.profile === "water") {
    const rows = lastBy(profile.readings, (r) => `${r.cycleIndex}|${r.instrumentCode}`);
    for (const part of chunk(rows)) {
      out.push(stmt(
        `insert into monitor.meas_water (cycle_id,instrument_id,depth_from_top_m,status,raw_text,source_ref,import_batch_id,created_by)
         select
           (select id from monitor.survey_cycle where project_id=$1 and type_code=$2 and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
           (select id from monitor.instrument where project_id=$1 and code=r.code),
           r.depth, r.status, null, r.source_ref, $3, $4
           from unnest($5::int[], $6::text[], $7::text[], $8::numeric[], $9::text[], $10::text[])
             as r(cycle_no, surveyed_at, code, depth, status, source_ref)
         on conflict (cycle_id, instrument_id) do update set
           depth_from_top_m=excluded.depth_from_top_m, status=excluded.status`,
        projectId, typeCode, batchId, ctx.actor,
        part.map((r) => cycleOf(r.cycleIndex)?.cycleNo ?? 0),
        part.map((r) => cycleOf(r.cycleIndex)?.surveyedAt ?? "1970-01-01"),
        part.map((r) => r.instrumentCode),
        part.map((r) => n(r.depthFromTopM)),
        part.map((r) => statusOf(r.status)),
        part.map((r) => r.sourceRef),
      ));
    }
  }

  if (profile.profile === "crack") {
    const rows = lastBy(profile.readings, (r) => `${r.cycleIndex}|${r.instrumentCode}`);
    for (const part of chunk(rows)) {
      out.push(stmt(
        `insert into monitor.meas_crack
          (cycle_id,instrument_id,length_mm,width_mm,elevation_m,method,status,raw_text,source_ref,import_batch_id,created_by)
         select
           (select id from monitor.survey_cycle where project_id=$1 and type_code=$2 and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
           (select id from monitor.instrument where project_id=$1 and code=r.code),
           r.length_mm, r.width_mm, r.elevation_m, r.method, r.status, r.raw_text, r.source_ref, $3, $4
           from unnest($5::int[], $6::text[], $7::text[], $8::numeric[], $9::numeric[], $10::numeric[], $11::text[], $12::text[], $13::text[], $14::text[])
             as r(cycle_no, surveyed_at, code, length_mm, width_mm, elevation_m, method, status, raw_text, source_ref)
         on conflict (cycle_id, instrument_id) do update set
           length_mm=excluded.length_mm, width_mm=excluded.width_mm, elevation_m=excluded.elevation_m, status=excluded.status`,
        projectId, typeCode, batchId, ctx.actor,
        part.map((r) => cycleOf(r.cycleIndex)?.cycleNo ?? 0),
        part.map((r) => cycleOf(r.cycleIndex)?.surveyedAt ?? "1970-01-01"),
        part.map((r) => r.instrumentCode),
        part.map((r) => n(r.lengthMm)),
        part.map((r) => n(r.widthMm)),
        part.map((r) => n(r.elevationM)),
        part.map((r) => t(r.method)),
        part.map((r) => statusOf(r.status)),
        part.map((r) => t(r.note)),
        part.map((r) => r.sourceRef),
      ));
    }
  }

  if (profile.profile === "incl_summary") {
    const values: Array<{ cycleIndex: number; code: string; quantity: string; value: number; instrumentCycleNo: number | null; sourceRef: string }> = [];
    for (const r of profile.readings) {
      const pairs: Array<[string, number | undefined]> = [
        ["max_a_base", r.dispABaseMm], ["depth_a_base", r.depthABaseM],
        ["max_b_base", r.dispBBaseMm], ["depth_b_base", r.depthBBaseM],
        ["max_a_prev", r.dispAPrevMm], ["depth_a_prev", r.depthAPrevM],
        ["max_b_prev", r.dispBPrevMm], ["depth_b_prev", r.depthBPrevM],
      ];
      for (const [quantity, value] of pairs) {
        if (value === undefined) continue;
        values.push({
          cycleIndex: r.cycleIndex, code: r.instrumentCode, quantity, value,
          instrumentCycleNo: r.instrumentCycleNo ?? null, sourceRef: r.sourceRef,
        });
      }
    }
    const rows = lastBy(values, (r) => `${r.cycleIndex}|${r.code}|${r.quantity}`);
    for (const part of chunk(rows)) {
      out.push(stmt(
        `insert into monitor.reference_value
          (project_id,cycle_id,instrument_id,quantity,value,unit,instrument_cycle_no,source_ref,created_by)
         select $1,
           (select id from monitor.survey_cycle where project_id=$1 and type_code=$2 and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
           (select id from monitor.instrument where project_id=$1 and code=r.code),
           r.quantity, r.value, 'mm', r.instrument_cycle_no, r.source_ref, $3
           from unnest($4::int[], $5::text[], $6::text[], $7::text[], $8::numeric[], $9::int[], $10::text[])
             as r(cycle_no, surveyed_at, code, quantity, value, instrument_cycle_no, source_ref)
         on conflict (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, '')) do nothing`,
        projectId, typeCode, ctx.actor,
        part.map((r) => cycleOf(r.cycleIndex)?.cycleNo ?? 0),
        part.map((r) => cycleOf(r.cycleIndex)?.surveyedAt ?? "1970-01-01"),
        part.map((r) => r.code),
        part.map((r) => r.quantity),
        part.map((r) => r.value),
        part.map((r) => r.instrumentCycleNo),
        part.map((r) => r.sourceRef),
      ));
    }
  }

  const noteRows = lastBy(notes, (r) => `${r.cycleIndex}|${r.code}`);
  for (const part of chunk(noteRows)) {
    out.push(stmt(
      `insert into monitor.site_note (project_id,instrument_id,cycle_id,kind,text,noted_at,import_batch_id,created_by)
       select $1,
         (select id from monitor.instrument where project_id=$1 and code=r.code),
         (select id from monitor.survey_cycle where project_id=$1 and type_code=$2 and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
         'obstructed', r.note, now(), $3, $4
         from unnest($5::text[], $6::int[], $7::text[], $8::text[]) as r(code, cycle_no, surveyed_at, note)`,
      projectId, typeCode, batchId, ctx.actor,
      part.map((r) => r.code),
      part.map((r) => cycleOf(r.cycleIndex)?.cycleNo ?? 0),
      part.map((r) => cycleOf(r.cycleIndex)?.surveyedAt ?? "1970-01-01"),
      part.map((r) => r.note),
    ));
  }
}

function buildDerivedPlan(parsed: WorkbookParseResult, ctx: ImportContext, cycleKeys: Map<string, CycleKey>) {
  const derived: DerivedRow[] = [];
  const cycleDerived: Array<{ key: string; quantity: string; value: number; unit: string }> = [];

  for (const profile of parsed.profiles) {
    const typeCode = profile.typeCode;
    const cycles = profile.cycles;
    const keyFor = (index: number) => ref(typeCode, index, cycles);
    const dateOf = (index: number) => cycles[index]?.surveyedAt ?? "1970-01-01";

    if (profile.profile === "position" && typeCode !== "settlement") {
      derived.push(...computePositionDeltas(profile.readings.map((r): PositionObservation => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, xM: r.xM, yM: r.yM, zM: r.zM,
      }))));
    }
    if (profile.profile === "settlement") {
      const result = computeSettlement(profile.readings.map((r): PositionObservation => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, zM: r.zM,
      })));
      derived.push(...result.rows);
      for (const c of result.cycles) {
        if (cycleKeys.has(c.cycleId)) cycleDerived.push({ key: c.cycleId, quantity: c.quantity, value: c.value, unit: c.unit });
      }
    }
    if (profile.profile === "tilt_pair") {
      derived.push(...computeTilt(profile.readings.map((r): TiltObservation => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, direction: r.direction, dUpperMm: r.dUpperMm, dLowerMm: r.dLowerMm,
        hUpper: r.hUpper, hLower: r.hLower,
      })), {
        heightUnit: profile.heightUnit,
        limitRatio: typeCode === "kingpost_tilt" ? 1 / 150 : 0.01,
      }));
    }
    if (profile.profile === "water") {
      const tops: Record<string, number> = {};
      const offsets: Record<string, number> = {};
      for (const i of profile.instruments) {
        if (i.pipeTopElevationM !== undefined) tops[i.code] = i.pipeTopElevationM;
        if (i.siteDatumOffsetM !== undefined) offsets[i.code] = i.siteDatumOffsetM;
      }
      derived.push(...computeWater(profile.readings.map((r): WaterObservation => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, depthFromTopM: r.depthFromTopM,
      })), tops, offsets));
    }
    if (profile.profile === "crack") {
      derived.push(...computeCrack(profile.readings.map((r): CrackObservation => ({
        instrumentId: r.instrumentCode, cycleId: keyFor(r.cycleIndex), surveyedAt: dateOf(r.cycleIndex),
        status: r.status, lengthMm: r.lengthMm, widthMm: r.widthMm,
      }))));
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

  interface DerivedBind {
    typeCode: string; cycleNo: number; surveyedAt: string; code: string;
    quantity: string; depthM: number | null; direction: string | null; value: number; unit: string;
    baseType: string | null; baseNo: number | null; baseAt: string | null;
    prevType: string | null; prevNo: number | null; prevAt: string | null;
  }
  const binds: DerivedBind[] = [];
  for (const d of derived) {
    const key = cycleKeys.get(d.cycleId);
    if (!key) continue;
    const base = d.baselineCycleId ? cycleKeys.get(d.baselineCycleId) : undefined;
    const prev = d.previousCycleId ? cycleKeys.get(d.previousCycleId) : undefined;
    if (d.baselineCycleId && !base) continue;
    if (d.previousCycleId && !prev) continue;
    binds.push({
      typeCode: key.typeCode, cycleNo: key.cycleNo, surveyedAt: key.surveyedAt, code: d.instrumentId,
      quantity: d.quantity, depthM: d.depthM ?? null, direction: d.direction ?? null, value: d.value, unit: d.unit,
      baseType: base?.typeCode ?? null, baseNo: base?.cycleNo ?? null, baseAt: base?.surveyedAt ?? null,
      prevType: prev?.typeCode ?? null, prevNo: prev?.cycleNo ?? null, prevAt: prev?.surveyedAt ?? null,
    });
  }
  const unique = lastBy(binds, (r) =>
    `${r.typeCode}|${r.cycleNo}|${r.surveyedAt}|${r.code}|${r.quantity}|${r.depthM ?? ""}|${r.direction ?? ""}`);
  const statements: SqlStatement[] = chunk(unique).map((part) => stmt(
    `insert into monitor.derived
      (cycle_id,instrument_id,quantity,depth_m,direction,value,unit,baseline_cycle_id,previous_cycle_id,algo_version,computed_at,created_by)
     select
       (select id from monitor.survey_cycle where project_id=$2 and type_code=r.type_code and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
       (select id from monitor.instrument where project_id=$2 and code=r.code),
       r.quantity, r.depth_m, r.direction, r.value, r.unit,
       (select id from monitor.survey_cycle where project_id=$2 and type_code=r.base_type and cycle_no=r.base_no and surveyed_at=r.base_at::timestamptz),
       (select id from monitor.survey_cycle where project_id=$2 and type_code=r.prev_type and cycle_no=r.prev_no and surveyed_at=r.prev_at::timestamptz),
       'm1', now(), $1
       from unnest(
         $3::text[], $4::int[], $5::text[], $6::text[],
         $7::text[], $8::numeric[], $9::text[], $10::numeric[], $11::text[],
         $12::text[], $13::int[], $14::text[],
         $15::text[], $16::int[], $17::text[]
       ) as r(
         type_code, cycle_no, surveyed_at, code,
         quantity, depth_m, direction, value, unit,
         base_type, base_no, base_at,
         prev_type, prev_no, prev_at
       )
     on conflict (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, '')) do update set
       value=excluded.value, baseline_cycle_id=excluded.baseline_cycle_id,
       previous_cycle_id=excluded.previous_cycle_id, algo_version='m1', computed_at=now()`,
    ctx.actor, ctx.projectId,
    part.map((r) => r.typeCode), part.map((r) => r.cycleNo), part.map((r) => r.surveyedAt), part.map((r) => r.code),
    part.map((r) => r.quantity), part.map((r) => r.depthM), part.map((r) => r.direction), part.map((r) => r.value), part.map((r) => r.unit),
    part.map((r) => r.baseType), part.map((r) => r.baseNo), part.map((r) => r.baseAt),
    part.map((r) => r.prevType), part.map((r) => r.prevNo), part.map((r) => r.prevAt),
  ));

  const cycleRows = lastBy(cycleDerived.flatMap((c) => {
    const key = cycleKeys.get(c.key);
    return key ? [{ ...c, ...key }] : [];
  }), (r) => `${r.typeCode}|${r.cycleNo}|${r.surveyedAt}|${r.quantity}`);
  for (const part of chunk(cycleRows)) {
    statements.push(stmt(
      `insert into monitor.derived_cycle (cycle_id,quantity,value,unit,algo_version,computed_at,created_by)
       select
         (select id from monitor.survey_cycle where project_id=$2 and type_code=r.type_code and cycle_no=r.cycle_no and surveyed_at=r.surveyed_at::timestamptz),
         r.quantity, r.value, r.unit, 'm1', now(), $1
         from unnest($3::text[], $4::int[], $5::text[], $6::text[], $7::numeric[], $8::text[])
           as r(type_code, cycle_no, surveyed_at, quantity, value, unit)
       on conflict (cycle_id, quantity) do update set value=excluded.value, unit=excluded.unit, computed_at=now()`,
      ctx.actor, ctx.projectId,
      part.map((r) => r.typeCode), part.map((r) => r.cycleNo), part.map((r) => r.surveyedAt),
      part.map((r) => r.quantity), part.map((r) => r.value), part.map((r) => r.unit),
    ));
  }
  return { statements, derivedRows: derived.length, cycleRows: cycleDerived.length };
}
