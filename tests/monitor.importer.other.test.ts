import { describe, expect, it } from "vitest";
import { parseWorkbook, type ParsedProfile } from "../src/lib/ingest/parseWorkbook";
import { syntheticOtherSheets } from "./helpers/syntheticOtherSheets";

const parsed = parseWorkbook(syntheticOtherSheets());
const byType = (typeCode: string) => parsed.profiles.find((p) => p.typeCode === typeCode) as ParsedProfile & { readings: Record<string, unknown>[] };

describe("T4 importer: remaining sheets (SYNTHETIC workbook)", () => {
  it("dispatches 7 source profiles and skips chart sheet 7.1", () => {
    expect(parsed.profiles.map((p) => p.typeCode)).toEqual([
      "inclinometer", "crane_tilt", "settlement", "crack_gauge", "piezometer", "kingpost_tilt", "slab_crack",
    ]);
    expect(parsed.skipped[0]).toMatch(/7.1/);
    expect(parsed.unmatched).toEqual([]);
  });

  it("INC summary keeps per-instrument cycle numbers and flags date-corrupted cells", () => {
    const inc = parsed.profiles[0] as Extract<ParsedProfile, { profile: "incl_summary" }>;
    expect(inc.cycles).toHaveLength(2);
    expect(inc.thresholds[0]).toMatchObject({ level1: 11, level2: 22, level3: 33, unit: "mm" });
    expect(inc.readings[0].instrumentCycleNo).toBe(1);
    expect(inc.readings[1].status).toBe("invalid");
    expect(inc.issues.some((i) => i.code === "DATE_IN_NUMBER_CELL")).toBe(true);
  });

  it("crane tilt pairs upper/lower points and parses 1%H conditional thresholds", () => {
    const tilt = byType("crane_tilt") as Extract<ParsedProfile, { profile: "tilt_pair" }>;
    expect(tilt.heightUnit).toBe("m");
    expect(tilt.readings).toHaveLength(2);
    expect(tilt.readings[0]).toMatchObject({ instrumentCode: "CT1", direction: "Y", dUpperMm: 1010, dLowerMm: 1000, hUpper: 25, hLower: 5 });
    expect(tilt.thresholds[0].level1).toBeCloseTo(0.01, 9);
    expect(tilt.thresholds[0].level3).toBeCloseTo(0.015, 9);
  });

  it("settlement converts cm thresholds and reads national benchmarks", () => {
    const s = byType("settlement") as Extract<ParsedProfile, { profile: "settlement" }>;
    expect(s.thresholds[0]).toMatchObject({ level1: 10, level2: 15, level3: 20, unit: "mm" });
    expect(s.controlPoints[0]).toMatchObject({ code: "MC1", zM: 10, crs: "national" });
    expect(s.readings).toHaveLength(4);
    expect(s.cycleCache).toHaveLength(2);
  });

  it("water extracts pipe top / site datum from the Excel formula", () => {
    const w = byType("piezometer") as Extract<ParsedProfile, { profile: "water" }>;
    expect(w.instruments[0]).toMatchObject({ pipeTopElevationM: 50, siteDatumOffsetM: 5 });
    expect(w.readings[0]).toMatchObject({ depthFromTopM: 1.25, cachedWaterLevelM: 43.75 });
  });

  it("wall crack reads coordinates and cached Δ; kingpost uses mm heights and ratios", () => {
    const wall = byType("crack_gauge") as Extract<ParsedProfile, { profile: "crack" }>;
    expect(wall.instruments[0]).toMatchObject({ code: "VN1", xM: 100, yM: 200 });
    expect((wall.readings[1] as { cached?: { lengthBaseMm?: number } }).cached?.lengthBaseMm).toBe(2);
    const kp = byType("kingpost_tilt") as Extract<ParsedProfile, { profile: "tilt_pair" }>;
    expect(kp.heightUnit).toBe("mm");
    expect(kp.thresholds[0].level1).toBeCloseTo(1 / 150, 9);
    expect(kp.thresholds[0].level3).toBeCloseTo(1 / 100, 9);
    expect(kp.readings[0]).toMatchObject({ instrumentCode: "K-1", direction: "X", hUpper: 2000, hLower: 100 });
  });

  it("slab crack log has no formulas or thresholds", () => {
    const slab = byType("slab_crack") as Extract<ParsedProfile, { profile: "crack" }>;
    expect(slab.readings[0]).toMatchObject({ instrumentCode: "B1-VNS1", lengthMm: 100, widthMm: 0.1, elevationM: 5 });
    expect(slab.thresholds).toEqual([]);
  });
});
