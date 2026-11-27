import { describe, expect, it } from "vitest";
import { evaluateAlerts, type Threshold } from "../src/lib/monitor/thresholds";
import type { DerivedRow } from "../src/lib/monitor/calc";

const derived = (value: number, quantity = "vector_xy_mm", unit = "mm"): DerivedRow[] => [{
  instrumentId: "SYN-N1", cycleId: "SYN-C2", quantity, value, unit,
}];
const threshold = (over: Partial<Threshold> = {}): Threshold => ({
  id: "syn-threshold", typeCode: "prism", quantity: "vector_xy_mm", unit: "mm",
  level1: 10, level2: 20, level3: 30, validFrom: "2026-01-01", ...over,
});
const ctx = { projectId: "syn-project" };

describe("T6: 3-level thresholds (SYNTHETIC)", () => {
  it("picks the highest exceeded level and its action", () => {
    expect(evaluateAlerts(derived(25), [threshold()], ctx)[0]).toMatchObject({ level: 2, action: "notify", thresholdValue: 20 });
    expect(evaluateAlerts(derived(35), [threshold()], ctx)[0]).toMatchObject({ level: 3, action: "stop_work" });
    expect(evaluateAlerts(derived(15), [threshold()], ctx)[0]).toMatchObject({ level: 1, action: "increase_frequency" });
  });

  it("uses |value| and never fires below level 1", () => {
    expect(evaluateAlerts(derived(-25), [threshold()], ctx)[0].level).toBe(2);
    expect(evaluateAlerts(derived(5), [threshold()], ctx)).toEqual([]);
  });

  it("converts threshold units (cm → mm) without changing the stored raw value", () => {
    const t = threshold({ unit: "cm", level1: 1, level2: 2, level3: 3 });
    expect(evaluateAlerts(derived(25), [t], ctx)[0]).toMatchObject({ level: 2, thresholdValue: 20, unit: "mm" });
  });

  it("respects conditional thresholds and never guesses when height is unknown", () => {
    const t = threshold({ condition: { h_lt_m: 30 }, level1: 10, level2: 20, level3: 30 });
    expect(evaluateAlerts(derived(25), [t], { ...ctx, heightByInstrument: { "SYN-N1": 29 } })[0].level).toBe(2);
    expect(evaluateAlerts(derived(25), [t], { ...ctx, heightByInstrument: { "SYN-N1": 31 } })).toEqual([]);
    expect(evaluateAlerts(derived(25), [t], ctx)).toEqual([]);
  });

  it("treats an empty condition object as unconditional", () => {
    expect(evaluateAlerts(derived(25), [threshold({ condition: {} })], ctx)[0].level).toBe(2);
  });

  it("matches threshold names that omit the derived unit suffix", () => {
    const t = threshold({ quantity: "vector_xy" });
    expect(evaluateAlerts(derived(25, "vector_xy_mm"), [t], ctx)[0].level).toBe(2);
    const inc = threshold({ id: "inc", quantity: "max_disp_abs" });
    expect(evaluateAlerts(derived(120, "max_disp_a_mm"), [inc], ctx)[0].level).toBe(3);
  });

  it("leaves items without a configured threshold silent", () => {
    expect(evaluateAlerts(derived(999, "water_level_m"), [threshold()], ctx)).toEqual([]);
  });

  it("honours the threshold's effective date window", () => {
    const t = threshold({ validFrom: "2026-06-01", validTo: "2026-12-01" });
    const at = (day: string) => ({ ...ctx, surveyedAtByCycle: { "SYN-C2": day } });
    expect(evaluateAlerts(derived(25), [t], at("2026-05-31"))).toEqual([]);
    expect(evaluateAlerts(derived(25), [t], at("2026-07-01"))[0].level).toBe(2);
    expect(evaluateAlerts(derived(25), [t], at("2026-12-01"))).toEqual([]);
  });

  it("produces a stable dedupe key per project/point/cycle/quantity/threshold", () => {
    const a = evaluateAlerts(derived(25), [threshold()], ctx)[0];
    expect(a.dedupeKey).toBe("syn-project|SYN-N1|SYN-C2|vector_xy_mm|syn-threshold");
  });
});
