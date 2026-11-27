import { describe, expect, it } from "vitest";
import {
  computeCrack, computePositionDeltas, computeSettlement, computeTilt, computeWater,
  findInclExtremes, inclExtremeRows, type CrackObservation, type InclReferenceRow,
  type PositionObservation, type TiltObservation, type WaterObservation,
} from "../src/lib/monitor/calc";

/** All numbers below are SYNTHETIC. No client data is stored in tests or Git. */
const pos = (
  instrumentId: string, cycleId: string, surveyedAt: string,
  xM?: number, yM?: number, zM?: number, status: PositionObservation["status"] = "ok",
): PositionObservation => ({ instrumentId, cycleId, surveyedAt, xM, yM, zM, status });

const value = (rows: { quantity: string; value: number }[], quantity: string, cycleId?: string) =>
  rows.find((r) => r.quantity === quantity && (!cycleId || ("cycleId" in r && r.cycleId === cycleId)))?.value;

describe("T2 engine: Δ position (the core of every report table)", () => {
  const observations: PositionObservation[] = [
    pos("SYN-P1", "c1", "2026-01-01", 100, 200, 10),
    pos("SYN-P1", "c2", "2026-01-04", undefined, undefined, undefined, "obstructed"),
    pos("SYN-P1", "c3", "2026-01-07", 100.012, 199.995, 10.004),
    pos("SYN-P1", "c4", "2026-01-10", 100.012, 199.995, 10.004),
  ];

  it("uses each point's own first valid reading as baseline and skips obstructed points", () => {
    const rows = computePositionDeltas(observations);
    expect(value(rows, "x_base_mm", "c3")).toBeCloseTo(12, 6);
    expect(value(rows, "y_base_mm", "c3")).toBeCloseTo(-5, 6);
    expect(value(rows, "vector_xy_mm", "c3")).toBeCloseTo(13, 6);
    expect(value(rows, "z_base_mm", "c3")).toBeCloseTo(4, 6);
    expect(rows.filter((r) => r.cycleId === "c2")).toEqual([]);
  });

  it("takes Δ previous from the nearest earlier VALID cycle, not from the previous spreadsheet row", () => {
    const rows = computePositionDeltas(observations);
    expect(rows.find((r) => r.quantity === "x_prev_mm" && r.cycleId === "c3")?.previousCycleId).toBe("c1");
    expect(value(rows, "x_prev_mm", "c3")).toBeCloseTo(12, 6);
    expect(value(rows, "x_prev_mm", "c4")).toBeCloseTo(0, 6);
  });

  it("honours an explicit baseline reset instead of guessing one", () => {
    const rows = computePositionDeltas([
      pos("SYN-P2", "c1", "2026-01-01", 100),
      pos("SYN-P2", "c3", "2026-01-07", 100.002),
      pos("SYN-P2", "c4", "2026-01-10", 100.005),
    ], { baselineOverrides: { "SYN-P2": { cycleId: "c3" } } });
    expect(value(rows, "x_base_mm", "c4")).toBeCloseTo(3, 6);
    expect(rows.find((r) => r.quantity === "x_base_mm" && r.cycleId === "c4")?.baselineCycleId).toBe("c3");
  });
});

describe("T2 engine: lún / settlement", () => {
  // SYNTHETIC levelled elevations in metres; negative Δ = settlement.
  const observations: PositionObservation[] = [
    pos("SYN-M1", "c1", "2026-01-01", undefined, undefined, 10),
    pos("SYN-M2", "c1", "2026-01-01", undefined, undefined, 20),
    pos("SYN-M1", "c2", "2026-01-31", undefined, undefined, 9.99),
    pos("SYN-M2", "c2", "2026-01-31", undefined, undefined, 19.985),
    pos("SYN-M1", "c3", "2026-03-02", undefined, undefined, 9.98),
    pos("SYN-M2", "c3", "2026-03-02", undefined, undefined, 19.97),
  ];

  it("computes ΔH in mm with a negative sign for settlement", () => {
    const { rows } = computeSettlement(observations);
    expect(value(rows, "dz_base_mm", "c2")).toBeCloseTo(-10, 6);
    expect(value(rows, "dz_base_mm", "c3")).toBeCloseTo(-20, 6);
    expect(value(rows, "dz_prev_mm", "c3")).toBeCloseTo(-10, 6);
  });

  it("aggregates per cycle and computes rates in mm/month from real day gaps", () => {
    const { cycles } = computeSettlement(observations);
    expect(value(cycles, "mean_prev_mm", "c2")).toBeCloseTo(-12.5, 6);
    expect(value(cycles, "min_prev_mm", "c2")).toBeCloseTo(-15, 6);
    expect(value(cycles, "max_prev_mm", "c2")).toBeCloseTo(-10, 6);
    expect(value(cycles, "rate_prev_mm_month", "c2")).toBeCloseTo(-12.5, 6);
    expect(value(cycles, "mean_base_mm", "c3")).toBeCloseTo(-25, 6);
    expect(value(cycles, "rate_base_mm_month", "c3")).toBeCloseTo(-12.5, 3);
  });

  it("never invents the unconfirmed 120000 denominator", () => {
    expect(value(computeSettlement(observations).cycles, "diff_settlement", "c3")).toBeUndefined();
    const withDenominator = computeSettlement(observations, { differentialDenominatorMm: 120000 });
    expect(value(withDenominator.cycles, "diff_settlement", "c3")).toBeCloseTo(10 / 120000, 9);
  });
});

describe("T2 engine: tilt, water, crack, inclinometer summary (synthetic)", () => {
  it("computes crane ε = f/Δh in consistent units and Δε vs the pair baseline", () => {
    const rows: TiltObservation[] = [
      { instrumentId: "SYN-C1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", direction: "X", dUpperMm: 1200, dLowerMm: 1190, hUpper: 10, hLower: 9 },
      { instrumentId: "SYN-C1", cycleId: "c2", surveyedAt: "2026-01-05", status: "ok", direction: "X", dUpperMm: 1205, dLowerMm: 1190, hUpper: 10, hLower: 9 },
    ];
    const out = computeTilt(rows, { heightUnit: "m", limitRatio: 0.01 });
    expect(value(out, "f_mm", "c1")).toBeCloseTo(10, 6);
    expect(value(out, "eps", "c1")).toBeCloseTo(0.01, 9);
    expect(value(out, "d_eps_base", "c2")).toBeCloseTo(0.005, 9);
    expect(value(out, "tilt_limit_m", "c2")).toBeCloseTo(0.01, 9);
  });

  it("uses |ε| for kingpost heights stored in mm", () => {
    const out = computeTilt([{
      instrumentId: "SYN-K1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok",
      direction: "Y", dUpperMm: -1010, dLowerMm: -1000, hUpper: 2000, hLower: 1000,
    }], { heightUnit: "mm" });
    expect(value(out, "eps", "c1")).toBeCloseTo(0.01, 9);
  });

  it("derives water level from pipe top and site datum", () => {
    const rows: WaterObservation[] = [
      { instrumentId: "SYN-N1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", depthFromTopM: 1.25 },
      { instrumentId: "SYN-N1", cycleId: "c2", surveyedAt: "2026-01-05", status: "ok", depthFromTopM: 1.30 },
    ];
    const out = computeWater(rows, { "SYN-N1": 50 }, { "SYN-N1": 5 });
    expect(value(out, "water_level_m", "c1")).toBeCloseTo(43.75, 6);
    expect(value(out, "dz_base_mm", "c2")).toBeCloseTo(-50, 6);
  });

  it("computes crack length/width deltas", () => {
    const rows: CrackObservation[] = [
      { instrumentId: "SYN-V1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", lengthMm: 10, widthMm: 1 },
      { instrumentId: "SYN-V1", cycleId: "c2", surveyedAt: "2026-01-05", status: "ok", lengthMm: 12, widthMm: 1.5 },
    ];
    const out = computeCrack(rows);
    expect(value(out, "length_base_mm", "c2")).toBeCloseTo(2, 6);
    expect(value(out, "width_prev_mm", "c2")).toBeCloseTo(0.5, 6);
  });

  it("finds inclinometer extremes with their depth (summary table, not a raw profile)", () => {
    const rows: InclReferenceRow[] = [
      { instrumentId: "SYN-I1", cycleId: "c1", direction: "A", valueMm: -12.5, depthM: -1 },
      { instrumentId: "SYN-I1", cycleId: "c1", direction: "A", valueMm: 20, depthM: -2 },
      { instrumentId: "SYN-I1", cycleId: "c1", direction: "B", valueMm: -5, depthM: -1.5 },
    ];
    const extremes = findInclExtremes(rows);
    expect(extremes.find((e) => e.direction === "A")?.valueMm).toBe(20);
    expect(extremes.find((e) => e.direction === "A")?.depthM).toBe(-2);
    expect(extremes.find((e) => e.direction === "max")?.valueMm).toBe(20);
    expect(value(inclExtremeRows(extremes), "max_disp_abs_mm", "c1")).toBe(20);
  });
});
