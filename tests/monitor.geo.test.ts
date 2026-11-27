import { describe, expect, it } from "vitest";
import { vn2000ToLatLon } from "../src/lib/util/geo";

describe("T7: VN-2000 → WGS84 for the map (synthetic coordinates)", () => {
  it("returns plausible Vietnam coordinates for a UTM-like point", () => {
    const { lat, lon } = vn2000ToLatLon(2_300_000, 585_000);
    expect(lat).toBeGreaterThan(8);
    expect(lat).toBeLessThan(24);
    expect(lon).toBeGreaterThan(100);
    expect(lon).toBeLessThan(110);
  });
  it("moves east when easting increases and north when northing increases", () => {
    const base = vn2000ToLatLon(2_300_000, 585_000);
    expect(vn2000ToLatLon(2_300_000, 586_000).lon).toBeGreaterThan(base.lon);
    expect(vn2000ToLatLon(2_301_000, 585_000).lat).toBeGreaterThan(base.lat);
  });
});
