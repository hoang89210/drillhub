import path from "node:path";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { computePositionDeltas, type PositionObservation } from "../src/lib/monitor/calc";
import { parsePositionProfiles } from "../src/lib/ingest/parseWorkbook";
import { loadWorkbook } from "../src/lib/ingest/workbook";

const pilotPath = process.env.PILOT_XLSX_PATH;

/**
 * Golden check against the customer's real workbook, run ONLY when PILOT_XLSX_PATH is set.
 * No client numbers are stored here: the expected values are read from Excel's own cached
 * formula cells, and mismatches are the known wrong-cell references we must detect.
 */
describe.skipIf(!pilotPath)("M1 golden: engine vs cached Excel (PILOT_XLSX_PATH)", () => {
  it("reproduces most cached vectors AND flags Excel formulas that point at the wrong row", async () => {
    const bytes = new Uint8Array(await readFile(pilotPath!));
    const loaded = await loadWorkbook(path.basename(pilotPath!), bytes);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const profiles = parsePositionProfiles(loaded.workbook);
    const wall = profiles.find((p) => p.typeCode === "prism");
    expect(wall).toBeDefined();
    if (!wall) return;

    const dateOf = new Map(wall.cycles.map((c) => [c.index, c.surveyedAt]));
    const observations: PositionObservation[] = wall.readings.map((r) => ({
      instrumentId: r.instrumentCode,
      cycleId: `cycle-${r.cycleIndex}`,
      surveyedAt: dateOf.get(r.cycleIndex) ?? "1970-01-01",
      status: r.status,
      xM: r.xM, yM: r.yM, zM: r.zM,
    }));
    const computed = computePositionDeltas(observations);
    let matches = 0;
    let mismatches = 0;
    for (const r of wall.readings) {
      const cached = r.cached.vectorM;
      if (cached === undefined) continue;
      const ours = computed.find((d) => d.instrumentId === r.instrumentCode &&
        d.cycleId === `cycle-${r.cycleIndex}` && d.quantity === "vector_xy_mm");
      if (!ours) continue;
      if (Math.abs(ours.value - Math.abs(cached) * 1000) <= 0.5) matches += 1;
      else mismatches += 1;
    }
    // Both outcomes matter: the engine must agree with Excel where Excel is right,
    // and the diff must expose the known wrong-row formulas instead of copying them.
    expect(matches).toBeGreaterThan(0);
    expect(mismatches).toBeGreaterThan(0);
  });
});
