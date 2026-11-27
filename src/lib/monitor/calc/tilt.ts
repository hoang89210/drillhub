import {
  ALGO_VERSION, byDateThenId, groupBy, isNum, resolveBaseline, usable,
  type BaselineOverride, type DerivedRow, type TiltObservation,
} from "./types";

export interface TiltOptions {
  /** crane_tilt stores heights in m; kingpost_tilt stores them in mm (question B7). */
  heightUnit: "m" | "mm";
  baselineOverrides?: Record<string, BaselineOverride>;
  /** Limit ratio ε, e.g. 0.01 (1%H) or 0.015 (1,5%H). Never guessed by the engine. */
  limitRatio?: number;
}

/**
 * f = d(upper) − d(lower) in mm; ε = f / Δh with consistent units; Δε vs the pair's own first
 * valid measurement. Kingpost uses |ε| because the source Excel applies ABS (direction lost).
 */
export function computeTilt(observations: TiltObservation[], options: TiltOptions): DerivedRow[] {
  const out: DerivedRow[] = [];
  const key = (o: TiltObservation) => `${o.instrumentId}|${o.direction}`;
  for (const [, rows] of groupBy(observations, key)) {
    const valid = rows.filter(usable).sort(byDateThenId);
    const epsOf = (o: TiltObservation): number | undefined => {
      if (!isNum(o.dUpperMm) || !isNum(o.dLowerMm) || !isNum(o.hUpper) || !isNum(o.hLower)) return undefined;
      const f = o.dUpperMm - o.dLowerMm;
      const hDelta = options.heightUnit === "m" ? (o.hUpper - o.hLower) * 1000 : (o.hUpper - o.hLower);
      if (hDelta === 0) return undefined;
      const eps = f / hDelta;
      return options.heightUnit === "mm" ? Math.abs(eps) : eps;
    };
    valid.forEach((row, i) => {
      const eps = epsOf(row);
      if (eps === undefined) return;
      const base = resolveBaseline(valid, i, options.baselineOverrides);
      const baseEps = epsOf(base);
      const prev = i > 0 ? valid[i - 1] : undefined;
      const prevEps = prev ? epsOf(prev) : undefined;
      const refs = {
        baselineCycleId: base.cycleId, previousCycleId: prev?.cycleId, direction: row.direction,
      };
      out.push({ instrumentId: row.instrumentId, cycleId: row.cycleId, quantity: "eps", value: eps, unit: "ratio", ...refs });
      if (baseEps !== undefined) out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "d_eps_base", value: eps - baseEps, unit: "ratio", ...refs,
      });
      if (prevEps !== undefined) out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "d_eps_prev", value: eps - prevEps, unit: "ratio", ...refs,
      });
      if (isNum(row.dUpperMm) && isNum(row.dLowerMm)) out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "f_mm", value: row.dUpperMm - row.dLowerMm, unit: "mm", ...refs,
      });
      if (options.limitRatio !== undefined && isNum(row.hUpper) && isNum(row.hLower)) {
        const hDelta = options.heightUnit === "m" ? row.hUpper - row.hLower : (row.hUpper - row.hLower) / 1000;
        out.push({
          instrumentId: row.instrumentId, cycleId: row.cycleId,
          quantity: "tilt_limit_m", value: Math.abs(hDelta) * options.limitRatio, unit: "m", ...refs,
        });
      }
    });
  }
  return out;
}

export { ALGO_VERSION };
