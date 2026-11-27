/** M1 calculation engine: pure functions, no DB/UI imports. Units are explicit in every row. */

export const ALGO_VERSION = "m1";

export type MeasureStatus = "ok" | "not_measured" | "obstructed" | "invalid";

export interface Observation {
  instrumentId: string;
  cycleId: string;
  /** ISO date (yyyy-mm-dd) or timestamp; used only for rates. */
  surveyedAt: string;
  status: MeasureStatus;
  /** Per-instrument cycle numbering (inclinometer); different from the shared survey cycle. */
  instrumentCycleNo?: number;
}

export interface PositionObservation extends Observation {
  xM?: number;
  yM?: number;
  zM?: number;
}

export interface TiltObservation extends Observation {
  direction: "X" | "Y" | "A" | "B";
  dUpperMm?: number;
  dLowerMm?: number;
  /** crane: metres; kingpost: millimetres (set heightUnit accordingly). */
  hUpper?: number;
  hLower?: number;
}

export interface WaterObservation extends Observation {
  depthFromTopM?: number;
}

export interface CrackObservation extends Observation {
  lengthMm?: number;
  widthMm?: number;
}

export interface InclReferenceRow {
  instrumentId: string;
  cycleId: string;
  direction: "A" | "B";
  valueMm: number;
  depthM: number;
  instrumentCycleNo?: number;
}

export interface DerivedRow {
  instrumentId: string;
  cycleId: string;
  quantity: string;
  value: number;
  unit: string;
  baselineCycleId?: string;
  previousCycleId?: string;
  direction?: string;
  depthM?: number;
}

export interface DerivedCycleRow {
  cycleId: string;
  quantity: string;
  value: number;
  unit: string;
}

/** Reset a point's baseline (NT-20 uses a chained baseline). Never silently applied. */
export interface BaselineOverride {
  cycleId?: string;
  validFrom?: string;
}

export const isNum = (v: number | undefined | null): v is number =>
  typeof v === "number" && Number.isFinite(v);

export const usable = (o: Observation): boolean => o.status === "ok";

export const toMm = (metres: number): number => metres * 1000;

export const byDateThenId = (a: Observation, b: Observation): number =>
  a.surveyedAt.localeCompare(b.surveyedAt) || a.cycleId.localeCompare(b.cycleId);

/** Group by key while preserving first-seen order. */
export function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

/** Days between two ISO dates; returns 0 for same-day / invalid dates. */
export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, (to - from) / 86_400_000);
}

export function resolveBaseline<T extends Observation>(
  valid: T[],
  index: number,
  overrides: Record<string, BaselineOverride> | undefined,
): T {
  const override = overrides?.[valid[index].instrumentId];
  if (override?.cycleId) {
    const idx = valid.findIndex((r) => r.cycleId === override.cycleId);
    if (idx >= 0 && idx <= index) return valid[idx];
  }
  if (override?.validFrom) {
    const idx = valid.findIndex((r) => r.surveyedAt >= override.validFrom!);
    if (idx >= 0 && idx <= index) return valid[idx];
  }
  return valid[0];
}
