import { describe, expect, it } from "vitest";
import { buildManualEntryPlan, isManualType } from "../src/lib/monitor/manualEntry";

const base = {
  projectId: "11111111-1111-4111-8111-111111111111",
  actor: "qa@synthetic.local",
  cycleNo: 9,
  surveyedAt: "2026-01-31",
};

describe("M2 T1: manual entry plan (SYNTHETIC)", () => {
  it("supports the 9 manual measure kinds but not the INC profile", () => {
    for (const t of ["prism", "crane_base", "strut", "settlement", "crane_tilt",
      "kingpost_tilt", "piezometer", "crack_gauge", "slab_crack"]) expect(isManualType(t)).toBe(true);
    expect(isManualType("inclinometer")).toBe(false);
  });

  it("writes raw position readings and derived Δ in one statement list", () => {
    const plan = buildManualEntryPlan({
      ...base, typeCode: "prism",
      readings: [
        { instrumentId: "22222222-2222-4222-8222-222222222222", xM: 100.01, yM: 200, zM: 5 },
      ],
    });
    const all = plan.statements.map((s) => s.text).join("\n");
    expect(all).toContain("insert into monitor.meas_position");
    expect(all).toContain("insert into monitor.derived ");
    expect(all).toContain("monitor.audit_log");
    expect(plan.cycleId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("computes settlement cycle aggregates in the same plan", () => {
    const plan = buildManualEntryPlan({
      ...base, typeCode: "settlement",
      readings: [{ instrumentId: "22222222-2222-4222-8222-222222222222", zM: 9.99 }],
    });
    expect(plan.statements.some((s) => s.text.includes("monitor.derived_cycle"))).toBe(true);
  });

  it("uses pipe attributes supplied by the caller for water level", () => {
    const plan = buildManualEntryPlan({
      ...base, typeCode: "piezometer",
      pipeTopByInstrument: { "22222222-2222-4222-8222-222222222222": 50 },
      siteDatumByInstrument: { "22222222-2222-4222-8222-222222222222": 5 },
      readings: [{ instrumentId: "22222222-2222-4222-8222-222222222222", depthFromTopM: 1.25 }],
    });
    expect(plan.statements.some((s) => s.text.includes("monitor.meas_water"))).toBe(true);
    expect(plan.statements.some((s) => s.values.includes("water_level_m"))).toBe(true);
  });

  it("rejects unsupported kinds and empty readings", () => {
    expect(() => buildManualEntryPlan({ ...base, typeCode: "inclinometer", readings: [] })).toThrow();
    expect(() => buildManualEntryPlan({ ...base, typeCode: "prism", readings: [] })).toThrow();
  });
});
