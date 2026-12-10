import "server-only";
import type { PoolClient, QueryResultRow } from "pg";
import { getPool } from "@/lib/data";
import { buildImportPlan, type ImportContext, type SqlStatement } from "./importPlan";
import { chunk, lastBy } from "./batchSql";
import { buildManualEntryPlan, type ManualEntryInput } from "./manualEntry";
import { buildInclProfilePlan, type InclProfileInput } from "./inclProfile";
import { buildInclSheetPlan, type InclSheetSave } from "./inclSheetPlan";
import type { WorkbookParseResult } from "@/lib/ingest/parseWorkbook";
import {
  computeCrack, computePositionDeltas, computeSettlement, computeTilt, computeWater,
  findInclExtremes, type CrackObservation, type PositionObservation, type TiltObservation,
  type WaterObservation,
} from "./calc";

export type ImportSummary = ReturnType<typeof buildImportPlan>["summary"];

/** Store one workbook and rebuild all derived values in a SINGLE transaction. */
export async function importWorkbook(
  parsed: WorkbookParseResult,
  ctx: ImportContext,
): Promise<ImportSummary> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const plan = buildImportPlan(parsed, ctx);
    for (const statement of plan.statements) await client.query(statement.text, statement.values);
    await refreshFact(client, ctx.projectId);
    await client.query("commit");
    return plan.summary;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Store one manually entered cycle + derived cache in a single transaction. */
export async function submitManualEntry(input: ManualEntryInput): Promise<{ cycleId: string; statements: number }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const pipeTopByInstrument: Record<string, number> = {};
    const siteDatumByInstrument: Record<string, number> = {};
    if (input.typeCode === "piezometer") {
      const q = await client.query<QueryResultRow & {
        code: string; pipe_top_elevation_m: string | null; site_datum_offset_m: string | null;
      }>(
        `select code,pipe_top_elevation_m,site_datum_offset_m from monitor.instrument where project_id=$1`,
        [input.projectId],
      );
      for (const row of q.rows) {
        if (row.pipe_top_elevation_m !== null) pipeTopByInstrument[row.code] = Number(row.pipe_top_elevation_m);
        if (row.site_datum_offset_m !== null) siteDatumByInstrument[row.code] = Number(row.site_datum_offset_m);
      }
    }
    const plan = buildManualEntryPlan({
      ...input,
      pipeTopByInstrument: { ...pipeTopByInstrument, ...input.pipeTopByInstrument },
      siteDatumByInstrument: { ...siteDatumByInstrument, ...input.siteDatumByInstrument },
    });
    for (const s of plan.statements) await client.query(s.text, s.values);
    await refreshFact(client, input.projectId);
    await client.query("commit");
    return { cycleId: plan.cycleId, statements: plan.statements.length };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Save the editable inclinometer sheet (raw A/B plus formula columns) in one transaction. */
export async function submitInclSheet(input: InclSheetSave): Promise<{ cycleId: string; statements: number; derivedRows: number }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const plan = buildInclSheetPlan(input);
    for (const s of plan.statements) await client.query(s.text, s.values);
    await refreshFact(client, input.projectId);
    await client.query("commit");
    return { cycleId: plan.cycleId, statements: plan.statements.length, derivedRows: plan.derivedRows };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Store a raw inclinometer profile (and derived extremes when a calibration scale is given). */
export async function submitInclProfile(input: InclProfileInput): Promise<{
  cycleId: string; statements: number; derivedRows: number;
}> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const plan = buildInclProfilePlan(input);
    for (const s of plan.statements) await client.query(s.text, s.values);
    await refreshFact(client, input.projectId);
    await client.query("commit");
    return { cycleId: plan.cycleId, statements: plan.statements.length, derivedRows: plan.derivedRows };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

interface CycleRow extends QueryResultRow { id: string; type_code: string; cycle_no: number; surveyed_at: Date }
interface InstrumentRow extends QueryResultRow {
  id: string; code: string; type_code: string; pipe_top_elevation_m: string | null; site_datum_offset_m: string | null;
}
interface PositionRow extends QueryResultRow {
  id: string; cycle_id: string; instrument_id: string; x_m: string | null; y_m: string | null; z_m: string | null; status: string;
}
interface TiltRow extends QueryResultRow {
  cycle_id: string; instrument_id: string; direction: "X" | "Y";
  d_upper_mm: string | null; d_lower_mm: string | null; h_upper_m: string | null; h_lower_m: string | null; status: string;
}
interface WaterRow extends QueryResultRow { cycle_id: string; instrument_id: string; depth_from_top_m: string | null; status: string }
interface CrackRow extends QueryResultRow {
  cycle_id: string; instrument_id: string; length_mm: string | null; width_mm: string | null; status: string;
}

const num = (v: string | null | undefined): number | undefined => {
  if (v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const iso = (v: Date | string): string => new Date(v).toISOString().slice(0, 10);

/** "Tính lại toàn dự án": wipe the cache and recompute from raw measurements, atomically. */
export async function recalculateProject(projectId: string, actor: string): Promise<{ derivedRows: number; cycleRows: number }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const cyclesQ = await client.query<CycleRow>(
      `select id,type_code,cycle_no,surveyed_at from monitor.survey_cycle where project_id=$1`, [projectId],
    );
    const instrumentsQ = await client.query<InstrumentRow>(
      `select id,code,type_code,pipe_top_elevation_m,site_datum_offset_m from monitor.instrument where project_id=$1`, [projectId],
    );
    const dateOf = new Map(cyclesQ.rows.map((c) => [c.id, iso(c.surveyed_at)]));
    const insById = new Map(instrumentsQ.rows.map((i) => [i.id, i]));
    const statements: SqlStatement[] = [];

    await client.query(
      `delete from monitor.derived where cycle_id in (select id from monitor.survey_cycle where project_id=$1)`, [projectId],
    );
    await client.query(
      `delete from monitor.derived_cycle where cycle_id in (select id from monitor.survey_cycle where project_id=$1)`, [projectId],
    );

    const positionQ = await client.query<PositionRow>(
      `select m.* from monitor.meas_position m join monitor.survey_cycle c on c.id=m.cycle_id
       where c.project_id=$1`, [projectId],
    );
    const byType = (type: string) => positionQ.rows.filter((r) => insById.get(r.instrument_id)?.type_code === type);
    for (const type of ["prism", "crane_base", "strut"]) {
      const obs: PositionObservation[] = byType(type).map((r) => ({
        instrumentId: r.instrument_id, cycleId: r.cycle_id, surveyedAt: dateOf.get(r.cycle_id) ?? "1970-01-01",
        status: r.status as PositionObservation["status"],
        xM: num(r.x_m), yM: num(r.y_m), zM: num(r.z_m),
      }));
      addDerived(statements, computePositionDeltas(obs), actor);
    }
    const settlement = computeSettlement(byType("settlement").map((r) => ({
      instrumentId: r.instrument_id, cycleId: r.cycle_id, surveyedAt: dateOf.get(r.cycle_id) ?? "1970-01-01",
      status: r.status as PositionObservation["status"], zM: num(r.z_m),
    })));
    addDerived(statements, settlement.rows, actor);
    for (const c of settlement.cycles) {
      statements.push({
        text: `insert into monitor.derived_cycle (cycle_id,quantity,value,unit,algo_version,computed_at,created_by)
               values ($1,$2,$3,$4,'m1',now(),$5)
               on conflict (cycle_id,quantity) do update set value=excluded.value,unit=excluded.unit,computed_at=now()`,
        values: [c.cycleId, c.quantity, c.value, c.unit, actor],
      });
    }

    const tiltQ = await client.query<TiltRow>(
      `select m.* from monitor.meas_tilt m join monitor.survey_cycle c on c.id=m.cycle_id
       where c.project_id=$1`, [projectId],
    );
    for (const type of ["crane_tilt", "kingpost_tilt"]) {
      const obs: TiltObservation[] = tiltQ.rows.filter((r) => insById.get(r.instrument_id)?.type_code === type).map((r) => ({
        instrumentId: r.instrument_id, cycleId: r.cycle_id, surveyedAt: dateOf.get(r.cycle_id) ?? "1970-01-01",
        status: r.status as TiltObservation["status"], direction: r.direction,
        dUpperMm: num(r.d_upper_mm), dLowerMm: num(r.d_lower_mm),
        hUpper: num(r.h_upper_m), hLower: num(r.h_lower_m),
      }));
      addDerived(statements, computeTilt(obs, {
        heightUnit: type === "kingpost_tilt" ? "mm" : "m",
        limitRatio: type === "kingpost_tilt" ? 1 / 150 : 0.01,
      }), actor);
    }

    const waterQ = await client.query<WaterRow>(
      `select m.* from monitor.meas_water m join monitor.survey_cycle c on c.id=m.cycle_id
       where c.project_id=$1`, [projectId],
    );
    const tops: Record<string, number> = {}, offsets: Record<string, number> = {};
    for (const i of instrumentsQ.rows) {
      if (i.pipe_top_elevation_m !== null) tops[i.id] = Number(i.pipe_top_elevation_m);
      if (i.site_datum_offset_m !== null) offsets[i.id] = Number(i.site_datum_offset_m);
    }
    addDerived(statements, computeWater(waterQ.rows.map((r) => ({
      instrumentId: r.instrument_id, cycleId: r.cycle_id, surveyedAt: dateOf.get(r.cycle_id) ?? "1970-01-01",
      status: r.status as WaterObservation["status"], depthFromTopM: num(r.depth_from_top_m),
    })), tops, offsets), actor);

    const crackQ = await client.query<CrackRow>(
      `select m.* from monitor.meas_crack m join monitor.survey_cycle c on c.id=m.cycle_id
       where c.project_id=$1`, [projectId],
    );
    addDerived(statements, computeCrack(crackQ.rows.map((r) => ({
      instrumentId: r.instrument_id, cycleId: r.cycle_id, surveyedAt: dateOf.get(r.cycle_id) ?? "1970-01-01",
      status: r.status as CrackObservation["status"], lengthMm: num(r.length_mm), widthMm: num(r.width_mm),
    }))), actor);

    const incQ = await client.query<QueryResultRow & {
      instrument_id: string; cycle_id: string; quantity: string; value: string;
    }>(
      `select r.instrument_id,r.cycle_id,r.quantity,r.value from monitor.reference_value r
       join monitor.survey_cycle c on c.id=r.cycle_id where c.project_id=$1 and r.quantity like 'max_%_base'`, [projectId],
    );
    const extremes = findInclExtremes(incQ.rows.flatMap((r) => {
      const direction = r.quantity.includes("_a_") ? "A" : "B";
      return [{
        instrumentId: r.instrument_id, cycleId: r.cycle_id, direction: direction as "A" | "B",
        valueMm: Number(r.value), depthM: 0,
      }];
    }));
    addDerived(statements, extremes.map((e) => ({
      instrumentId: e.instrumentId, cycleId: e.cycleId,
      quantity: e.direction === "max" ? "max_disp_abs_mm" : `max_disp_${e.direction.toLowerCase()}_mm`,
      value: e.valueMm, unit: "mm", depthM: e.depthM, direction: e.direction,
    })), actor);

    for (const s of statements) await client.query(s.text, s.values);
    await refreshFact(client, projectId);
    await client.query(
      `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
       values ($1,'recalculate','derived', $2, null, $3, now())`,
      [actor, projectId, JSON.stringify({ derivedRows: statements.filter((s) => s.text.includes("monitor.derived ")).length })],
    );
    await client.query("commit");
    const cycleRows = statements.filter((s) => s.text.includes("monitor.derived_cycle")).length;
    return { derivedRows: statements.length - cycleRows - 1, cycleRows };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Rebuild the narrow fact table. Skip only when migration 0009 is not applied yet. */
async function refreshFact(client: PoolClient, projectId: string): Promise<void> {
  try {
    await client.query("select monitor.refresh_fact_measurement($1)", [projectId]);
  } catch (error) {
    if ((error as { code?: string }).code === "42883") return;
    throw error;
  }
}

function addDerived(out: SqlStatement[], rows: Array<{
  instrumentId: string; cycleId: string; quantity: string; value: number; unit: string;
  baselineCycleId?: string; previousCycleId?: string; depthM?: number; direction?: string;
}>, actor: string): void {
  const unique = lastBy(rows, (d) =>
    `${d.cycleId}|${d.instrumentId}|${d.quantity}|${d.depthM ?? ""}|${d.direction ?? ""}`);
  for (const part of chunk(unique)) {
    out.push({
      text: `insert into monitor.derived
        (cycle_id,instrument_id,quantity,depth_m,direction,value,unit,baseline_cycle_id,previous_cycle_id,algo_version,computed_at,created_by)
       select r.cycle_id, r.instrument_id, r.quantity, r.depth_m, r.direction, r.value, r.unit,
              r.baseline_cycle_id, r.previous_cycle_id, 'm1', now(), $1
         from unnest($2::uuid[], $3::uuid[], $4::text[], $5::numeric[], $6::text[], $7::numeric[], $8::text[], $9::uuid[], $10::uuid[])
           as r(cycle_id, instrument_id, quantity, depth_m, direction, value, unit, baseline_cycle_id, previous_cycle_id)
       on conflict (cycle_id,instrument_id,quantity,coalesce(depth_m,-1),coalesce(direction,'')) do update set
         value=excluded.value, baseline_cycle_id=excluded.baseline_cycle_id,
         previous_cycle_id=excluded.previous_cycle_id, algo_version='m1', computed_at=now()`,
      values: [
        actor,
        part.map((d) => d.cycleId),
        part.map((d) => d.instrumentId),
        part.map((d) => d.quantity),
        part.map((d) => d.depthM ?? null),
        part.map((d) => d.direction ?? null),
        part.map((d) => d.value),
        part.map((d) => d.unit),
        part.map((d) => d.baselineCycleId ?? null),
        part.map((d) => d.previousCycleId ?? null),
      ],
    });
  }
}
