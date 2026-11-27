import { describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "@/lib/alerts/rules";
import { buildMapData, geofenceStatus } from "@/lib/mapdata";
import { generateSnapshot } from "@/lib/sim/seed";

const square = [
  { lat: 21, lon: 105.8 },
  { lat: 21, lon: 105.81 },
  { lat: 21.01, lon: 105.81 },
  { lat: 21.01, lon: 105.8 },
];

describe("geofence status (map + rig pages)", () => {
  it("inside / on edge = inside; outside within buffer = not flagged; beyond buffer = flagged", () => {
    expect(geofenceStatus({ lat: 21.005, lon: 105.805 }, square, 200)).toEqual({ outside: false, distanceOutM: 0 });
    expect(geofenceStatus({ lat: 21.01, lon: 105.805 }, square, 0).outside).toBe(false); // on edge
    const near = geofenceStatus({ lat: 21.0109, lon: 105.805 }, square, 200); // ~100 m north
    expect(near.outside).toBe(false);
    expect(near.distanceOutM).toBeGreaterThan(90);
    expect(near.distanceOutM).toBeLessThan(110);
    expect(geofenceStatus({ lat: 21.013, lon: 105.805 }, square, 200).outside).toBe(true); // ~330 m
  });
  it("invalid coordinates are always outside; no boundary => never flagged", () => {
    expect(geofenceStatus({ lat: 121, lon: 105.8 }, square, 200).outside).toBe(true);
    expect(geofenceStatus({ lat: 21, lon: 105.8 }, [], 200).outside).toBe(false);
  });
  it("demo map data: KD-02 is outside, others inside; buffer follows the geofence rule", () => {
    const now = new Date("2026-11-27T05:00:00Z");
    const snap = generateSnapshot({ asOf: "2026-11-27", now });
    const d = buildMapData(snap, DEFAULT_RULES, "2026-11-27", now);
    expect(d.geofenceBufferM).toBe(200);
    expect(d.rigs.filter((r) => r.outside).map((r) => r.code)).toEqual(["KD-02"]);
    expect(d.holes.length).toBe(30);
    expect(d.boundary.length).toBeGreaterThan(3);
    const raised = DEFAULT_RULES.map((r) => (r.kind === "geofence" ? { ...r, params: { bufferM: 5000 } } : r));
    expect(buildMapData(snap, raised, "2026-11-27", now).rigs.some((r) => r.outside)).toBe(false);
  });
  it("VN2000 holes are listed as 'no position' instead of being plotted", () => {
    const now = new Date("2026-11-27T05:00:00Z");
    const snap = generateSnapshot({ asOf: "2026-11-27", now });
    snap.boreholes[0] = { ...snap.boreholes[0], crs: "VN2000", x: 585000, y: 2325000, lat: undefined, lon: undefined };
    const d = buildMapData(snap, DEFAULT_RULES, "2026-11-27", now);
    expect(d.holesWithoutPosition).toEqual([snap.boreholes[0].code]);
    expect(d.holes.length).toBe(29);
  });
});
