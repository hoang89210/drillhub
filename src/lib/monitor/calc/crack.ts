import {
  ALGO_VERSION, byDateThenId, groupBy, isNum, resolveBaseline, usable,
  type BaselineOverride, type CrackObservation, type DerivedRow,
} from "./types";

/** Cracks: Δ length and Δ width in mm, vs the crack's own first and nearest earlier valid reads. */
export function computeCrack(
  observations: CrackObservation[],
  options: { baselineOverrides?: Record<string, BaselineOverride> } = {},
): DerivedRow[] {
  const out: DerivedRow[] = [];
  for (const [, rows] of groupBy(observations, (o) => o.instrumentId)) {
    const valid = rows.filter(usable).sort(byDateThenId);
    valid.forEach((row, i) => {
      const base = resolveBaseline(valid, i, options.baselineOverrides);
      const prev = i > 0 ? valid[i - 1] : undefined;
      const refs = { baselineCycleId: base.cycleId, previousCycleId: prev?.cycleId };
      for (const [quantity, key] of [["length", "lengthMm"], ["width", "widthMm"]] as const) {
        const current = row[key];
        const baseValue = base[key];
        if (!isNum(current) || !isNum(baseValue)) continue;
        out.push({
          instrumentId: row.instrumentId, cycleId: row.cycleId,
          quantity: `${quantity}_base_mm`, value: current - baseValue, unit: "mm", ...refs,
        });
        if (prev && isNum(prev[key])) out.push({
          instrumentId: row.instrumentId, cycleId: row.cycleId,
          quantity: `${quantity}_prev_mm`, value: current - prev[key]!, unit: "mm", ...refs,
        });
      }
    });
  }
  return out;
}

export { ALGO_VERSION };
