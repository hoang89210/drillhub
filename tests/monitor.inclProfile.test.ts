import { describe, expect, it } from "vitest";
import { buildInclProfilePlan } from "../src/lib/monitor/inclProfile";

const base = {
  projectId: "11111111-1111-4111-8111-111111111111",
  instrumentId: "22222222-2222-4222-8222-222222222222",
  cycleNo: 3,
  surveyedAt: "2026-07-31",
  actor: "qa@synthetic.local",
};

describe("M2 batch 2: inclinometer depth profile (SYNTHETIC)", () => {
  it("stores raw readings without inventing a calibration scale", () => {
    const plan = buildInclProfilePlan({
      ...base,
      rows: [
        { depthM: -0.5, aPlus: 10, aMinus: 2, bPlus: 1, bMinus: 0 },
        { depthM: -1.0, aPlus: 20, aMinus: 4, bPlus: 2, bMinus: 0 },
      ],
    });
    expect(plan.derivedRows).toBe(0);
    expect(plan.statements.filter((s) => s.text.includes("monitor.meas_incl"))).toHaveLength(2);
    expect(plan.statements.some((s) => s.text.includes("monitor.derived"))).toBe(false);
  });

  it("derives extremes only when scalePerUnit is supplied", () => {
    const plan = buildInclProfilePlan({
      ...base,
      scalePerUnit: 0.5,
      rows: [
        { depthM: -0.5, aPlus: 10, aMinus: 2 },
        { depthM: -1.0, aPlus: 40, aMinus: 0 },
      ],
    });
    // (40-0)*0.5 = 20 mm is the larger A extreme
    expect(plan.derivedRows).toBeGreaterThan(0);
    const derived = plan.statements.filter((s) => s.text.includes("insert into monitor.derived"));
    expect(derived.some((s) => s.values.includes("max_disp_a_mm") && s.values.includes(20))).toBe(true);
  });

  it("rejects empty profiles", () => {
    expect(() => buildInclProfilePlan({ ...base, rows: [] })).toThrow(/độ sâu/i);
  });
});
