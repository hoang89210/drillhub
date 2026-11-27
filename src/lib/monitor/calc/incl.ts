import { ALGO_VERSION, groupBy, type DerivedRow, type InclReferenceRow } from "./types";

export interface InclExtreme {
  instrumentId: string;
  cycleId: string;
  direction: "A" | "B" | "max";
  valueMm: number;
  depthM: number;
  instrumentCycleNo?: number;
}

/**
 * M1 works from the client's INC summary table (no raw A+/A− profile available yet).
 * Find the largest |displacement| and its depth for each direction and cycle; the sign
 * convention (report negative vs Excel positive) stays with the caller (open question A4).
 */
export function findInclExtremes(rows: InclReferenceRow[]): InclExtreme[] {
  const out: InclExtreme[] = [];
  for (const [, group] of groupBy(rows, (r) => `${r.instrumentId}|${r.cycleId}`)) {
    let maxA: InclExtreme | undefined;
    let maxB: InclExtreme | undefined;
    for (const r of group) {
      const candidate: InclExtreme = {
        instrumentId: r.instrumentId, cycleId: r.cycleId, direction: r.direction,
        valueMm: r.valueMm, depthM: r.depthM, instrumentCycleNo: r.instrumentCycleNo,
      };
      const current = r.direction === "A" ? maxA : maxB;
      if (!current || Math.abs(r.valueMm) > Math.abs(current.valueMm)) {
        if (r.direction === "A") maxA = candidate; else maxB = candidate;
      }
    }
    for (const e of [maxA, maxB]) if (e) out.push(e);
    const overall = [maxA, maxB].filter((e): e is InclExtreme => !!e)
      .sort((a, b) => Math.abs(b.valueMm) - Math.abs(a.valueMm))[0];
    if (overall) out.push({ ...overall, direction: "max" });
  }
  return out;
}

/** Convert extremes into cache rows ready for `derived`. */
export function inclExtremeRows(extremes: InclExtreme[]): DerivedRow[] {
  return extremes.map((e) => ({
    instrumentId: e.instrumentId, cycleId: e.cycleId,
    quantity: e.direction === "max" ? "max_disp_abs_mm" : `max_disp_${e.direction.toLowerCase()}_mm`,
    value: e.valueMm, unit: "mm", depthM: e.depthM, direction: e.direction,
  }));
}

export { ALGO_VERSION };
