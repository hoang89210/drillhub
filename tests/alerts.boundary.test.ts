import { describe, expect, it } from "vitest";
import { predicates } from "@/lib/alerts/engine";
import { DEFAULT_RULES } from "@/lib/alerts/rules";
import { parseSpt } from "@/lib/ingest/excel";
import { elapsedFraction } from "@/lib/metrics";
import { qaJson } from "./helpers";

type Case = { id: string; rule: string; name: string; input: Record<string, any>; expected_alert: boolean; ambiguous: boolean };
const fx = qaJson<{ defaults: Record<string, any>; cases: Case[] }>("alerts", "boundary_cases.json");
const D = fx.defaults;
const poly = (D.geofence_polygon_lonlat as [number, number][]).map(([lon, lat]) => ({ lon, lat }));

/**
 * Every case in QA's boundary_cases.json (reference_oracle.py semantics, DECISIONS "Bổ sung 11:55":
 * strict comparisons) is run through the same pure predicates the engine uses, with the fixture's
 * own defaults — which must equal DEFAULT_RULES (asserted below).
 */
function evaluate(c: Case): boolean {
  const i = c.input;
  switch (c.rule) {
    case "R1_schedule_delay": {
      const r = elapsedFraction(i.start, i.end, i.as_of);
      const planned = r == null ? null : i.design_m * r;
      if (i.planned_m != null && planned != null && c.id !== "AL-R1-13") expect(planned).toBeCloseTo(i.planned_m, 6);
      const p = c.id === "AL-R1-13" ? i.planned_m : planned; // R1-13 = project aggregate (planned given)
      return p != null && predicates.progressDelay(p, i.actual_m, D.schedule_delay_pct, D.min_planned_m);
    }
    case "R2_rig_stop":
      return predicates.rigStopped(i.current_stop_minutes, D.rig_stop_hours);
    case "R3_core_recovery":
      return predicates.lowCoreRecovery(i.core_recovery_pct, D.core_recovery_min_pct);
    case "R4_spt_abnormal": {
      let n: number | null | undefined = i.n;
      let refusal: boolean | undefined = i.refusal;
      if (n == null && "raw" in i) {
        const s = parseSpt(i.raw);
        n = s?.n ?? null;
        refusal = s?.refusal ?? false;
      }
      return predicates.sptAbnormal({ n, refusal, depthM: i.depth_m, prevSameTypeN: i.prev_same_type_n });
    }
    case "R5_depth_exceeds_design":
      return predicates.overDesignDepth(i.actual_depth_m, i.design_depth_m, D.over_design_tolerance_m);
    case "R6_no_iot_data":
      return predicates.iotSilent(i.minutes_since_last_reading, i.rig_status, D.no_iot_minutes);
    case "R7_geofence":
      return predicates.outsideGeofence({ lon: i.lon, lat: i.lat }, poly, D.geofence_buffer_m);
    case "R8_rqd_low":
      return predicates.lowRqd(i.rqd_pct, D.rqd_min_pct);
    default:
      throw new Error(`unknown rule ${c.rule}`);
  }
}

describe("QA alert boundary cases (reference_oracle.py)", () => {
  it("has all 70 cases", () => expect(fx.cases.length).toBeGreaterThanOrEqual(70));
  it("fixture defaults == app DEFAULT_RULES", () => {
    const p = (kind: string) => DEFAULT_RULES.find((r) => r.kind === kind)!.params;
    expect(p("progress_delay")).toEqual({ thresholdPct: D.schedule_delay_pct, minPlannedM: D.min_planned_m });
    expect(p("rig_stopped").hours).toBe(D.rig_stop_hours);
    expect(p("low_core_recovery").minPct).toBe(D.core_recovery_min_pct);
    expect(p("low_rqd").minPct).toBe(D.rqd_min_pct);
    expect(p("iot_silence").minutes).toBe(D.no_iot_minutes);
    expect(p("over_design_depth").toleranceM).toBe(D.over_design_tolerance_m);
    expect(p("geofence").bufferM).toBe(D.geofence_buffer_m);
  });
  for (const c of fx.cases) {
    it(`${c.id} ${c.name}${c.ambiguous ? " [ambiguous]" : ""}`, () => {
      expect(evaluate(c)).toBe(c.expected_alert);
    });
  }
});

describe("DECISIONS 'Bổ sung 11:55' default thresholds", () => {
  const p = (kind: string) => DEFAULT_RULES.find((r) => r.kind === kind)!.params;
  it("rule defaults", () => {
    expect(p("progress_delay")).toEqual({ thresholdPct: 20, minPlannedM: 5 });
    expect(p("rig_stopped")).toEqual({ hours: 2 });
    expect(p("low_core_recovery")).toEqual({ minPct: 85 });
    expect(p("low_rqd")).toEqual({ minPct: 25 });
    expect(DEFAULT_RULES.find((r) => r.kind === "low_rqd")!.severity).toBe("info");
    expect(p("iot_silence")).toEqual({ minutes: 15 });
    expect(p("over_design_depth")).toEqual({ toleranceM: 0.5 });
    expect(p("geofence")).toEqual({ bufferM: 200 });
  });
  it("over design depth > 0.5 m (strict)", () => {
    expect(predicates.overDesignDepth(30.5, 30, 0.5)).toBe(false);
    expect(predicates.overDesignDepth(30.51, 30, 0.5)).toBe(true);
  });
  it("IoT silence only while drilling", () => {
    expect(predicates.iotSilent(16, "drilling", 15)).toBe(true);
    expect(predicates.iotSilent(500, "moving", 15)).toBe(false);
    expect(predicates.iotSilent(500, "idle", 15)).toBe(false);
    expect(predicates.iotSilent(15, "drilling", 15)).toBe(false);
  });
  it("geofence > 200 m outside; on edge = inside; invalid coords = alert", () => {
    const mPerDegLon = 111_320 * Math.cos((10.78 * Math.PI) / 180);
    expect(predicates.outsideGeofence({ lon: 106.7 - 150 / mPerDegLon, lat: 10.78 }, poly, 200)).toBe(false);
    expect(predicates.outsideGeofence({ lon: 106.7 - 250 / mPerDegLon, lat: 10.78 }, poly, 200)).toBe(true);
    expect(predicates.outsideGeofence({ lon: 106.7, lat: 10.78 }, poly, 200)).toBe(false);
    expect(predicates.outsideGeofence({ lon: 10.78, lat: 106.705 }, poly, 200)).toBe(true);
  });
  it("RQD < 25% (strict)", () => {
    expect(predicates.lowRqd(24.9, 25)).toBe(true);
    expect(predicates.lowRqd(25, 25)).toBe(false);
    expect(predicates.lowRqd(null, 25)).toBe(false);
  });
});
