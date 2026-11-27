import {
  ALGO_VERSION, byDateThenId, groupBy, isNum, resolveBaseline, toMm, usable,
  type BaselineOverride, type DerivedRow, type WaterObservation,
} from "./types";

export interface WaterOptions {
  baselineOverrides?: Record<string, BaselineOverride>;
}

/** Water level = (pipe top elevation − site datum offset) − depth from pipe top. */
export function computeWater(
  observations: WaterObservation[],
  pipeTopElevationM: Record<string, number>,
  siteDatumOffsetM: Record<string, number>,
  options: WaterOptions = {},
): DerivedRow[] {
  const out: DerivedRow[] = [];
  for (const [, rows] of groupBy(observations, (o) => o.instrumentId)) {
    const valid = rows.filter(usable).sort(byDateThenId);
    valid.forEach((row, i) => {
      const depth = row.depthFromTopM;
      const top = pipeTopElevationM[row.instrumentId];
      const offset = siteDatumOffsetM[row.instrumentId] ?? 0;
      if (!isNum(depth) || !isNum(top)) return;
      const level = top - offset - depth;
      out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "water_level_m", value: level, unit: "m",
      });
      const base = resolveBaseline(valid, i, options.baselineOverrides);
      const prev = i > 0 ? valid[i - 1] : undefined;
      const baseDepth = base.depthFromTopM;
      if (isNum(baseDepth)) out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "dz_base_mm", value: toMm(baseDepth - depth), unit: "mm",
        baselineCycleId: base.cycleId, previousCycleId: prev?.cycleId,
      });
      if (prev && isNum(prev.depthFromTopM)) out.push({
        instrumentId: row.instrumentId, cycleId: row.cycleId,
        quantity: "dz_prev_mm", value: toMm(prev.depthFromTopM - depth), unit: "mm",
        baselineCycleId: base.cycleId, previousCycleId: prev.cycleId,
      });
    });
  }
  return out;
}

export { ALGO_VERSION };
