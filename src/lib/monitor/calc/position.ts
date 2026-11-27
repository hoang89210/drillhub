import {
  ALGO_VERSION, byDateThenId, groupBy, isNum, resolveBaseline, toMm, usable,
  type BaselineOverride, type DerivedRow, type PositionObservation,
} from "./types";

export interface PositionOptions {
  /** Explicit, audited baseline resets (e.g. NT-20). Never guessed by the engine. */
  baselineOverrides?: Record<string, BaselineOverride>;
  /** Include the baseline point itself as zero deltas. Default true. */
  includeBaseline?: boolean;
}

/**
 * Δ vs the instrument's own first valid measurement and vs its nearest earlier valid
 * measurement (never by spreadsheet row position). Obstructed / not measured / invalid
 * points are skipped and never become a reference. All deltas are in mm.
 */
export function computePositionDeltas(
  observations: PositionObservation[],
  options: PositionOptions = {},
): DerivedRow[] {
  const out: DerivedRow[] = [];
  for (const [, rows] of groupBy(observations, (o) => o.instrumentId)) {
    const valid = rows.filter(usable).sort(byDateThenId);
    valid.forEach((row, i) => {
      if (i === 0 && options.includeBaseline === false) return;
      const base = resolveBaseline(valid, i, options.baselineOverrides);
      const prev = i > 0 ? valid[i - 1] : undefined;
      const refs = { baselineCycleId: base.cycleId, previousCycleId: prev?.cycleId };
      for (const axis of ["x", "y", "z"] as const) {
        const current = row[`${axis}M`];
        const baseValue = base[`${axis}M`];
        if (!isNum(current) || !isNum(baseValue)) continue;
        out.push({
          instrumentId: row.instrumentId, cycleId: row.cycleId,
          quantity: `${axis}_base_mm`, value: toMm(current - baseValue), unit: "mm", ...refs,
        });
        if (prev) {
          const prevValue = prev[`${axis}M`];
          if (isNum(prevValue)) out.push({
            instrumentId: row.instrumentId, cycleId: row.cycleId,
            quantity: `${axis}_prev_mm`, value: toMm(current - prevValue), unit: "mm", ...refs,
          });
        }
      }
      const dx = out.find((r) => r.cycleId === row.cycleId && r.instrumentId === row.instrumentId && r.quantity === "x_base_mm");
      const dy = out.find((r) => r.cycleId === row.cycleId && r.instrumentId === row.instrumentId && r.quantity === "y_base_mm");
      if (dx && dy) out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "vector_xy_mm", value: Math.hypot(dx.value, dy.value), unit: "mm", ...refs,
      });
    });
  }
  return out;
}

/** Small helper for callers that need a single instrument's latest vector. */
export function latestVector(rows: DerivedRow[], instrumentId: string): DerivedRow | undefined {
  return rows.filter((r) => r.instrumentId === instrumentId && r.quantity === "vector_xy_mm").at(-1);
}

export { ALGO_VERSION };
