import type { Borehole, DataSnapshot, DrillSession } from "@/lib/domain/types";
import { dateRange, diffDays } from "@/lib/util/dates";
import { round } from "@/lib/util/random";

export type HoleStatus = "done" | "in_progress" | "not_started";

export interface HoleProgress {
  code: string;
  designDepth: number;
  currentDepth: number; // max reached depth
  meters: number; // sum of drilled intervals
  status: HoleStatus;
  pct: number;
  lastDate?: string;
  rigCode?: string;
}

/** Definitions (shared with QA): done = reached depth >= design; in progress = 0 < depth < design. */
export function holeProgress(boreholes: Borehole[], sessions: DrillSession[], asOf?: string): HoleProgress[] {
  const agg = new Map<string, { depth: number; meters: number; last?: string; rig?: string }>();
  for (const s of sessions) {
    if (asOf && s.date > asOf) continue;
    const a = agg.get(s.boreholeCode) ?? { depth: 0, meters: 0 };
    a.depth = Math.max(a.depth, s.toDepth);
    a.meters += s.toDepth - s.fromDepth;
    if (!a.last || s.date >= a.last) {
      a.last = s.date;
      a.rig = s.rigCode;
    }
    agg.set(s.boreholeCode, a);
  }
  return boreholes.map((b) => {
    const a = agg.get(b.code);
    const depth = a?.depth ?? 0;
    const status: HoleStatus = depth <= 0 ? "not_started" : depth >= b.designDepth ? "done" : "in_progress";
    return {
      code: b.code,
      designDepth: b.designDepth,
      currentDepth: round(depth, 2),
      meters: round(a?.meters ?? 0, 2),
      status,
      pct: round(Math.min(100, (depth / b.designDepth) * 100), 1),
      lastDate: a?.last,
      rigCode: a?.rig,
    };
  });
}

export interface ProgressPoint {
  date: string;
  actualCum: number;
  planCum: number;
  actualDay: number;
}

/** Fraction (0..1) of a plan window elapsed at the END of `asOf` (inclusive day counting). */
/**
 * DECISIONS #6 / QA oracle (LOCKED shape): ratio = (asOf − start) / (end − start), clamped to [0, 1].
 * Start date → 0, end date → 1. start == end (or missing) → null: no plan curve, never an alert (no divide by zero).
 */
export function elapsedFraction(start: string | undefined, end: string | undefined, asOf: string): number | null {
  if (!start || !end) return null;
  const span = diffDays(start, end);
  if (span <= 0) return null;
  return Math.min(Math.max(diffDays(start, asOf) / span, 0), 1);
}

/** planned_m(t) = design depth × elapsed fraction of the hole's plan window (project window if missing); null if undefined. */
export function plannedMetersOrNull(b: Borehole, snap: Pick<DataSnapshot, "project">, asOf: string): number | null {
  const r = elapsedFraction(b.plannedStart ?? snap.project.startDate, b.plannedEnd ?? snap.project.endDate, asOf);
  return r == null ? null : b.designDepth * r;
}

export function plannedMetersForHole(b: Borehole, snap: Pick<DataSnapshot, "project">, asOf: string): number {
  return plannedMetersOrNull(b, snap, asOf) ?? 0;
}

export function plannedToDate(snap: DataSnapshot, asOf: string): number {
  return snap.boreholes.reduce((a, b) => a + plannedMetersForHole(b, snap, asOf), 0);
}

export function actualToDate(sessions: DrillSession[], asOf: string): number {
  return sessions.filter((s) => s.date <= asOf).reduce((a, s) => a + (s.toDepth - s.fromDepth), 0);
}

/** Pure delay predicate shared by the alert rule and QA boundary tests: strict ">" and planned ≥ minPlanned. */
export function delayPct(plannedM: number, actualM: number): number | null {
  if (!(plannedM > 0)) return null;
  return ((plannedM - actualM) / plannedM) * 100;
}

export interface HoleDelay {
  code: string;
  plannedM: number;
  actualM: number; // reached depth capped at design (over-drilling must not hide other holes' delay)
  delayPct: number | null;
}

export function holeDelays(snap: DataSnapshot, asOf: string): HoleDelay[] {
  const prog = new Map(holeProgress(snap.boreholes, snap.sessions, asOf).map((h) => [h.code, h]));
  return snap.boreholes.map((b) => {
    const plannedM = round(plannedMetersForHole(b, snap, asOf), 2);
    const actualM = round(Math.min(prog.get(b.code)?.currentDepth ?? 0, b.designDepth), 2);
    const d = delayPct(plannedM, actualM);
    return { code: b.code, plannedM, actualM, delayPct: d == null ? null : round(d, 1) };
  });
}

/** Project delay = Σ planned vs Σ actual over all holes (DECISIONS #6). Positive = behind, in %. */
export function projectDelay(snap: DataSnapshot, asOf: string): { plannedM: number; actualM: number; delayPct: number | null } {
  const hd = holeDelays(snap, asOf);
  const plannedM = round(hd.reduce((a, h) => a + h.plannedM, 0), 2);
  const actualM = round(hd.reduce((a, h) => a + h.actualM, 0), 2);
  const d = delayPct(plannedM, actualM);
  return { plannedM, actualM, delayPct: d == null ? null : round(d, 1) };
}

export function scheduleDelayPct(snap: DataSnapshot, asOf: string): number {
  return projectDelay(snap, asOf).delayPct ?? 0;
}

/** Actual cumulative metres vs plan (Σ per-hole planned curves). */
export function progressSeries(snap: DataSnapshot, asOf: string): ProgressPoint[] {
  const perDay = new Map<string, number>();
  for (const s of snap.sessions) perDay.set(s.date, (perDay.get(s.date) ?? 0) + (s.toDepth - s.fromDepth));
  let from = snap.project.startDate;
  let to = snap.project.endDate;
  for (const b of snap.boreholes) {
    if (b.plannedStart && b.plannedStart < from) from = b.plannedStart;
    if (b.plannedEnd && b.plannedEnd > to) to = b.plannedEnd;
  }
  for (const s of snap.sessions) if (s.date < from) from = s.date;
  if (asOf > to) to = asOf;
  let cum = 0;
  return dateRange(from, to).map((date) => {
    const day = date <= asOf ? perDay.get(date) ?? 0 : 0;
    cum += day;
    return { date, actualCum: round(cum, 1), planCum: round(plannedToDate(snap, date), 1), actualDay: round(day, 1) };
  });
}

export interface RigProductivity {
  rigCode: string;
  supplier: string;
  status: string;
  meters: number;
  runHours: number;
  downHours: number;
  metersPerRunHour: number;
  activeDays: number;
  metersPerDay: number;
  utilizationPct: number; // run / (run + down)
}

export function rigProductivity(snap: DataSnapshot, range?: { from?: string; to?: string }): RigProductivity[] {
  const inRange = (d: string) => (!range?.from || d >= range.from) && (!range?.to || d <= range.to);
  const codes = new Set([...snap.rigs.map((r) => r.code), ...snap.sessions.map((s) => s.rigCode)]);
  return [...codes].sort().map((code) => {
    const rig = snap.rigs.find((r) => r.code === code);
    const ss = snap.sessions.filter((s) => s.rigCode === code && inRange(s.date));
    const meters = ss.reduce((a, s) => a + s.toDepth - s.fromDepth, 0);
    const run = ss.reduce((a, s) => a + s.runHours, 0);
    const down = ss.reduce((a, s) => a + s.downHours, 0);
    const days = new Set(ss.map((s) => s.date)).size;
    return {
      rigCode: code,
      supplier: rig?.supplier ?? "—",
      status: rig?.status ?? "idle",
      meters: round(meters, 1),
      runHours: round(run, 1),
      downHours: round(down, 1),
      metersPerRunHour: run > 0 ? round(meters / run, 2) : 0,
      activeDays: days,
      metersPerDay: days > 0 ? round(meters / days, 1) : 0,
      utilizationPct: run + down > 0 ? round((run / (run + down)) * 100, 1) : 0,
    };
  });
}

export function downtimeByReason(sessions: DrillSession[], range?: { from?: string; to?: string }): { reason: string; hours: number }[] {
  const m = new Map<string, number>();
  for (const s of sessions) {
    if (s.downHours <= 0) continue;
    if (range?.from && s.date < range.from) continue;
    if (range?.to && s.date > range.to) continue;
    const r = s.downReason?.trim() || "Không ghi lý do";
    m.set(r, (m.get(r) ?? 0) + s.downHours);
  }
  return [...m.entries()].map(([reason, hours]) => ({ reason, hours: round(hours, 1) })).sort((a, b) => b.hours - a.hours);
}

export interface QualitySummary {
  boreholeCode: string;
  runs: number;
  avgRecovery: number | null;
  minRecovery: number | null;
  avgRqd: number | null;
}

/** Length-weighted averages are standard in core logging; we also expose the simple mean for QA parity. */
export function qualityByHole(snap: DataSnapshot): QualitySummary[] {
  const by = new Map<string, typeof snap.coreRuns>();
  for (const c of snap.coreRuns) by.set(c.boreholeCode, [...(by.get(c.boreholeCode) ?? []), c]);
  return [...by.entries()]
    .map(([code, runs]) => {
      const rq = runs.filter((r) => r.rqd != null);
      return {
        boreholeCode: code,
        runs: runs.length,
        avgRecovery: round(runs.reduce((a, r) => a + r.recoveryPct, 0) / runs.length, 1),
        minRecovery: Math.min(...runs.map((r) => r.recoveryPct)),
        avgRqd: rq.length ? round(rq.reduce((a, r) => a + (r.rqd ?? 0), 0) / rq.length, 1) : null,
      };
    })
    .sort((a, b) => a.boreholeCode.localeCompare(b.boreholeCode));
}

export function overallQuality(snap: DataSnapshot): { avgRecovery: number | null; avgRqd: number | null; runs: number } {
  const runs = snap.coreRuns;
  if (!runs.length) return { avgRecovery: null, avgRqd: null, runs: 0 };
  const rq = runs.filter((r) => r.rqd != null);
  return {
    avgRecovery: round(runs.reduce((a, r) => a + r.recoveryPct, 0) / runs.length, 2),
    avgRqd: rq.length ? round(rq.reduce((a, r) => a + (r.rqd ?? 0), 0) / rq.length, 2) : null,
    runs: runs.length,
  };
}

export interface DashboardKpis {
  asOf: string;
  designMeters: number;
  actualMeters: number;
  plannedMeters: number;
  delayPct: number;
  holes: { total: number; done: number; inProgress: number; notStarted: number };
  todayMeters: number;
  todayDownHours: number;
  avgRecovery: number | null;
  avgRqd: number | null;
}

export function dashboardKpis(snap: DataSnapshot, asOf: string): DashboardKpis {
  const hp = holeProgress(snap.boreholes, snap.sessions, asOf);
  const today = snap.sessions.filter((s) => s.date === asOf);
  const q = overallQuality(snap);
  return {
    asOf,
    designMeters: round(snap.boreholes.reduce((a, b) => a + b.designDepth, 0), 1),
    actualMeters: round(actualToDate(snap.sessions, asOf), 1),
    plannedMeters: round(plannedToDate(snap, asOf), 1),
    delayPct: scheduleDelayPct(snap, asOf),
    holes: {
      total: hp.length,
      done: hp.filter((h) => h.status === "done").length,
      inProgress: hp.filter((h) => h.status === "in_progress").length,
      notStarted: hp.filter((h) => h.status === "not_started").length,
    },
    todayMeters: round(today.reduce((a, s) => a + s.toDepth - s.fromDepth, 0), 1),
    todayDownHours: round(today.reduce((a, s) => a + s.downHours, 0), 1),
    avgRecovery: q.avgRecovery,
    avgRqd: q.avgRqd,
  };
}
