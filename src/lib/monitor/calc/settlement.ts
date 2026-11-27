import {
  ALGO_VERSION, byDateThenId, daysBetween, groupBy, isNum, resolveBaseline, toMm, usable,
  type BaselineOverride, type DerivedCycleRow, type DerivedRow, type PositionObservation,
} from "./types";

export interface SettlementOptions {
  baselineOverrides?: Record<string, BaselineOverride>;
  /**
   * Excel divides |min − max| by a hard-coded 120000 whose meaning is unconfirmed (question B6).
   * The engine computes `diff_settlement` ONLY when the client supplies the denominator.
   */
  differentialDenominatorMm?: number;
}

function aggregate(values: number[]): { mean: number; min: number; max: number } | undefined {
  if (values.length === 0) return undefined;
  const sum = values.reduce((a, b) => a + b, 0);
  return { mean: sum / values.length, min: Math.min(...values), max: Math.max(...values) };
}

/**
 * Settlement: ΔH in mm with "−" = settlement, "+" = heave; per-cycle mean/min/max,
 * rates in mm/month and (only when confirmed) differential settlement.
 * Height input is already the levelled elevation in metres (not staff readings).
 */
export function computeSettlement(
  observations: PositionObservation[],
  options: SettlementOptions = {},
): { rows: DerivedRow[]; cycles: DerivedCycleRow[] } {
  const rows: DerivedRow[] = [];
  const byInstrument = groupBy(observations, (o) => o.instrumentId);

  for (const [, all] of byInstrument) {
    const valid = all.filter(usable).sort(byDateThenId);
    valid.forEach((row, i) => {
      const z = row.zM;
      if (!isNum(z)) return;
      const base = resolveBaseline(valid, i, options.baselineOverrides);
      const prev = i > 0 ? valid[i - 1] : undefined;
      const refs = { baselineCycleId: base.cycleId, previousCycleId: prev?.cycleId };
      if (isNum(base.zM)) rows.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "dz_base_mm", value: toMm(z - base.zM), unit: "mm", ...refs,
      });
      if (prev && isNum(prev.zM)) rows.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "dz_prev_mm", value: toMm(z - prev.zM), unit: "mm", ...refs,
      });
    });
  }

  // Cycle order follows surveyed dates; a cycle spanning two days uses its first date.
  const cycleDates = new Map<string, string>();
  for (const o of [...observations].sort(byDateThenId)) {
    if (!cycleDates.has(o.cycleId)) cycleDates.set(o.cycleId, o.surveyedAt);
  }
  const cycleOrder = [...cycleDates.entries()].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
  const firstDate = cycleOrder[0]?.[1];

  const cycles: DerivedCycleRow[] = [];
  cycleOrder.forEach(([cycleId, date], index) => {
    const prevDate = index > 0 ? cycleOrder[index - 1][1] : undefined;
    const take = (quantity: string) =>
      rows.filter((r) => r.cycleId === cycleId && r.quantity === quantity).map((r) => r.value);

    const prev = aggregate(take("dz_prev_mm"));
    const base = aggregate(take("dz_base_mm"));
    if (prev) {
      for (const [quantity, value] of [
        ["mean_prev_mm", prev.mean], ["min_prev_mm", prev.min], ["max_prev_mm", prev.max],
      ] as const) cycles.push({ cycleId, quantity, value, unit: "mm" });
    }
    if (base) {
      for (const [quantity, value] of [
        ["mean_base_mm", base.mean], ["min_base_mm", base.min], ["max_base_mm", base.max],
      ] as const) cycles.push({ cycleId, quantity, value, unit: "mm" });
      // Excel's "lún nhỏ nhất" = MAX(IF(C<0,C)): the negative value closest to zero.
      const mag = aggregate(take("dz_base_mm").filter((v) => v < 0));
      if (mag) cycles.push({ cycleId, quantity: "min_settlement_magnitude_mm", value: mag.max, unit: "mm" });
    }

    if (prev && prevDate) {
      const days = daysBetween(prevDate, date);
      if (days > 0) cycles.push({ cycleId, quantity: "rate_prev_mm_month", value: prev.mean / (days / 30), unit: "mm/month" });
    }
    if (base && firstDate) {
      const days = daysBetween(firstDate, date);
      if (days > 0) cycles.push({ cycleId, quantity: "rate_base_mm_month", value: base.mean / (days / 30), unit: "mm/month" });
    }
    if (base && options.differentialDenominatorMm && options.differentialDenominatorMm !== 0) {
      cycles.push({
        cycleId, quantity: "diff_settlement",
        value: Math.abs(base.min - base.max) / options.differentialDenominatorMm, unit: "ratio",
      });
    }
  });

  return { rows, cycles };
}

export { ALGO_VERSION };
