import "server-only";
import type { QueryResultRow } from "pg";
import { getPool, dataSource } from "@/lib/data";
import { vn2000ToLatLon } from "@/lib/util/geo";

export interface MonitorValue { quantity: string; value: number; unit: string; level?: number }
export interface SeriesPoint { date: string; value: number; quantity: string }
export interface MonitorPoint {
  id: string; code: string; typeCode: string; status: string; crs: string;
  lat?: number; lon?: number; latestDate?: string; values: MonitorValue[]; alertLevel?: number;
}
export interface SummaryThreshold {
  typeCode?: string; quantity: string; unit: string; level1?: number; level2?: number; level3?: number;
}
export interface MonitorSummary {
  points: MonitorPoint[];
  series: Record<string, SeriesPoint[]>;
  thresholds: SummaryThreshold[];
  counts: { total: number; level1: number; level2: number; level3: number; openAlerts: number };
  latestCycle?: string;
}

interface InstrumentRow extends QueryResultRow {
  id: string; code: string; type_code: string; status: string; crs: string | null;
  x: string | null; y: string | null;
}
interface DerivedRow extends QueryResultRow {
  instrument_id: string; quantity: string; value: string; unit: string; surveyed_at: Date; cycle_id: string;
}
interface AlertRow extends QueryResultRow { instrument_id: string; level: number }
interface CycleRow extends QueryResultRow { surveyed_at: Date }
interface ThresholdSummaryRow extends QueryResultRow {
  type_code: string | null; quantity: string; unit: string;
  level1: string | null; level2: string | null; level3: string | null;
}

export interface CycleOption { surveyedAt: string; cycleNo: number | null; label: string | null; typeCode: string }

/** Survey cycles available for the dashboard period filter (newest first). */
export async function listSurveyCycles(projectId: string): Promise<CycleOption[]> {
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return [];
  const q = await getPool().query<{
    surveyed_at: Date; cycle_no: number | null; label: string | null; type_code: string;
  }>(
    `select distinct on (surveyed_at) surveyed_at,cycle_no,label,type_code
     from monitor.survey_cycle where project_id=$1 order by surveyed_at desc,type_code`, [projectId],
  );
  return q.rows.map((r) => ({
    surveyedAt: new Date(r.surveyed_at).toISOString().slice(0, 10),
    cycleNo: r.cycle_no, label: r.label, typeCode: r.type_code,
  }));
}

export interface SummaryFilter { cycleNo?: number; toDate?: string }

/**
 * One row per point × quantity. Do NOT select every historical derived row here:
 * a full workbook expands each raw reading into 4–7 quantities (~29k rows) and the
 * Vercel Hobby response cap is 4.5 MB.
 */
export const SUMMARY_LATEST_SQL = `select distinct on (d.instrument_id, d.quantity)
       d.instrument_id, d.quantity, d.value, d.unit, d.cycle_id, c.surveyed_at
     from monitor.derived d
     join monitor.survey_cycle c on c.id = d.cycle_id
    where c.project_id = $1
      and d.value is not null
      and ($2::int is null or c.cycle_no <= $2)
      and ($3::date is null or c.surveyed_at <= $3::date)
    order by d.instrument_id, d.quantity, c.surveyed_at desc, d.cycle_id desc`;

/**
 * Chart series only, one headline quantity per instrument type.
 * Joins derived × survey_cycle × instrument, never the five raw meas_* tables.
 */
export const SUMMARY_SERIES_SQL = `select d.instrument_id, d.quantity, d.value, d.unit, d.cycle_id, c.surveyed_at
     from monitor.derived d
     join monitor.survey_cycle c on c.id = d.cycle_id
     join monitor.instrument i on i.id = d.instrument_id
    where c.project_id = $1
      and d.value is not null
      and d.quantity = case i.type_code
            when 'piezometer' then 'water_level_m'
            when 'settlement' then 'dz_base_mm'
            when 'inclinometer' then 'max_disp_abs_mm'
            when 'crane_tilt' then 'd_eps_base'
            when 'kingpost_tilt' then 'd_eps_base'
            when 'crack_gauge' then 'width_base_mm'
            when 'slab_crack' then 'width_base_mm'
            else 'vector_xy_mm'
          end
      and (d.direction is null or d.direction in ('X', 'A', 'max'))
      and ($2::int is null or c.cycle_no <= $2)
      and ($3::date is null or c.surveyed_at <= $3::date)
    order by c.surveyed_at asc`;

/** Dashboard payload: positions, latest values, alert levels and time series for each point. */
export async function getMonitorSummary(projectId: string, filter: SummaryFilter = {}): Promise<MonitorSummary> {
  const empty: MonitorSummary = {
    points: [], series: {}, thresholds: [],
    counts: { total: 0, level1: 0, level2: 0, level3: 0, openAlerts: 0 },
  };
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return empty;

  const pool = getPool();
  const filterArgs = [projectId, filter.cycleNo ?? null, filter.toDate ?? null];
  const [instruments, latestValues, seriesRows, alerts, latest, thresholdsQ] = await Promise.all([
    pool.query<InstrumentRow>(
      `select id,code,type_code,status,crs,x,y from monitor.instrument where project_id=$1 order by code`, [projectId],
    ),
    pool.query<DerivedRow>(SUMMARY_LATEST_SQL, filterArgs),
    pool.query<DerivedRow>(SUMMARY_SERIES_SQL, filterArgs),
    pool.query<AlertRow>(
      `select instrument_id,level from monitor.alert_event where project_id=$1 and status <> 'resolved'`, [projectId],
    ),
    pool.query<CycleRow>(
      `select max(surveyed_at) as surveyed_at from monitor.survey_cycle where project_id=$1`, [projectId],
    ),
    pool.query<ThresholdSummaryRow>(
      `select type_code,quantity,unit,level1,level2,level3 from monitor.threshold_set where project_id=$1`, [projectId],
    ),
  ]);

  const alertLevel = new Map<string, number>();
  for (const a of alerts.rows) alertLevel.set(a.instrument_id, Math.max(alertLevel.get(a.instrument_id) ?? 0, a.level));
  const series: Record<string, SeriesPoint[]> = {};
  for (const d of seriesRows.rows) {
    const list = series[d.instrument_id] ?? [];
    list.push({
      date: new Date(d.surveyed_at).toISOString().slice(0, 10),
      value: Number(d.value), quantity: d.quantity,
    });
    series[d.instrument_id] = list;
  }
  const byInstrument = new Map<string, Map<string, MonitorValue>>();
  const latestDateByInstrument = new Map<string, string>();
  for (const d of latestValues.rows) {
    const date = new Date(d.surveyed_at).toISOString().slice(0, 10);
    const prev = latestDateByInstrument.get(d.instrument_id);
    if (!prev || date > prev) latestDateByInstrument.set(d.instrument_id, date);
    const level = alertLevel.get(d.instrument_id);
    const values = byInstrument.get(d.instrument_id) ?? new Map<string, MonitorValue>();
    values.set(d.quantity, {
      quantity: d.quantity, value: Number(d.value), unit: d.unit,
      ...(level ? { level } : {}),
    });
    byInstrument.set(d.instrument_id, values);
  }

  const points: MonitorPoint[] = instruments.rows.map((i) => {
    const x = i.x === null ? NaN : Number(i.x);
    const y = i.y === null ? NaN : Number(i.y);
    const geo = Number.isFinite(x) && Number.isFinite(y) && (i.crs === null || /VN-2000/i.test(i.crs))
      ? vn2000ToLatLon(x, y) : undefined;
    const values = [...(byInstrument.get(i.id)?.values() ?? [])];
    const dates = series[i.id]?.map((s) => s.date).filter(Boolean) ?? [];
    return {
      id: i.id, code: i.code, typeCode: i.type_code, status: i.status, crs: i.crs ?? "local",
      ...(geo ? geo : {}), latestDate: latestDateByInstrument.get(i.id) ?? dates.at(-1), values,
      ...(alertLevel.get(i.id) ? { alertLevel: alertLevel.get(i.id) } : {}),
    };
  });

  const thresholds = thresholdsQ.rows.map((t) => ({
    ...(t.type_code ? { typeCode: t.type_code } : {}), quantity: t.quantity, unit: t.unit,
    level1: t.level1 === null ? undefined : Number(t.level1),
    level2: t.level2 === null ? undefined : Number(t.level2),
    level3: t.level3 === null ? undefined : Number(t.level3),
  }));

  return {
    points, series, thresholds,
    counts: {
      total: points.length,
      level1: points.filter((p) => p.alertLevel === 1).length,
      level2: points.filter((p) => p.alertLevel === 2).length,
      level3: points.filter((p) => p.alertLevel === 3).length,
      openAlerts: alerts.rowCount ?? alerts.rows.length,
    },
    latestCycle: latest.rows[0]?.surveyed_at ? new Date(latest.rows[0].surveyed_at).toISOString().slice(0, 10) : undefined,
  };
}
