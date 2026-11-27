import { describe, expect, it } from "vitest";
import { parsePositionProfiles } from "../src/lib/ingest/parseWorkbook";
import { syntheticPositionWorkbook } from "./helpers/syntheticWorkbook";

const parsed = () => parsePositionProfiles(syntheticPositionWorkbook());
const wall = () => parsed()[0];

describe("T3 importer: position sheets 1/3/11 (SYNTHETIC workbook)", () => {
  it("recognises all three position profiles", () => {
    const all = parsed();
    expect(all.map((p) => p.typeCode)).toEqual(["prism", "crane_base", "strut"]);
    expect(all[2].crs).toBe("local");
  });

  it("reads cycles with ISO dates and keeps split cycles distinct", () => {
    expect(wall().cycles).toHaveLength(3);
    expect(wall().cycles[0]).toMatchObject({ cycleNo: 1, label: "CK1", surveyedAt: "2026-01-01" });
  });

  it("reads raw X/Y/Z from columns B–D and cached formula results only for cross-check", () => {
    const reading = wall().readings.find((r) => r.sourceRef.endsWith("A23"))!;
    expect(reading.xM).toBeCloseTo(100.012, 6);
    expect(reading.cached.dxBaseM).toBeCloseTo(0.012, 6);
    expect(reading.cached.vectorM).toBeCloseTo(0.013, 6);
  });

  it("marks 'Vướng…' rows as obstructed and keeps the original note", () => {
    const r = wall().readings.find((x) => x.instrumentCode === "SYN-N2" && x.cycleIndex === 1)!;
    expect(r.status).toBe("obstructed");
    expect(r.note).toMatch(/Vướng/);
    expect(r.cached).toEqual({});
  });

  it("reads control points and converts cm thresholds to mm", () => {
    expect(wall().controlPoints[0]).toMatchObject({ code: "D1", xM: 1000, crs: "VN-2000" });
    expect(wall().thresholds[0]).toMatchObject({ level1: 10, level2: 20, level3: 30, unit: "mm" });
    expect(parsed()[1].thresholds[0]).toMatchObject({ level1: 30, level3: 50, unit: "mm" });
    expect(parsed()[1].thresholds[0].level2).toBeUndefined();
  });

  it("reports exact repeats and derives group codes", () => {
    expect(wall().issues.some((i) => i.code === "REPEATED_VALUES")).toBe(true);
    expect(parsed()[1].instruments[0].groupCode).toBe("SYN-CT1");
    expect(wall().rowsOk).toBe(4);
    expect(wall().rowsError).toBe(1);
  });
});
