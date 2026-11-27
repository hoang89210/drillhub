import { describe, expect, it } from "vitest";
import type { IotReading } from "@/lib/domain/types";
import { statusTimeline, timelineShare } from "@/lib/rigs";

const r = (min: number, status?: IotReading["status"], rig = "KD-01"): IotReading => ({ rigCode: rig, ts: new Date(Date.UTC(2026, 10, 27, 0, min)).toISOString(), lat: 21, lon: 105.8, status });
const from = new Date(Date.UTC(2026, 10, 27, 0, 0));
const to = new Date(Date.UTC(2026, 10, 27, 2, 0));

describe("rig status timeline", () => {
  it("merges same-status readings; status holds until next reading", () => {
    const segs = statusTimeline([r(0, "drilling"), r(10, "drilling"), r(20, "idle"), r(30)], "KD-01", from, new Date(Date.UTC(2026, 10, 27, 0, 40)));
    expect(segs.map((s) => [s.status, s.minutes])).toEqual([
      ["drilling", 20],
      ["idle", 20],
    ]);
  });
  it("gaps longer than 30 min become no_data, also before first / after last reading", () => {
    const segs = statusTimeline([r(10, "drilling"), r(80, "drilling")], "KD-01", from, to);
    expect(segs.map((s) => [s.status, s.minutes])).toEqual([
      ["no_data", 10],
      ["drilling", 30],
      ["no_data", 40],
      ["drilling", 30],
      ["no_data", 10],
    ]);
    expect(Object.values(timelineShare(segs)).reduce((a, b) => a + b, 0)).toBe(120);
  });
  it("ignores other rigs, out-of-order input, future readings; empty => all no_data", () => {
    const segs = statusTimeline([r(50, "idle"), r(0, "drilling"), r(5, "down", "KD-02"), r(500, "down")], "KD-01", from, new Date(Date.UTC(2026, 10, 27, 1, 0)));
    expect(segs.map((s) => s.status)).toEqual(["drilling", "no_data", "idle"]);
    expect(statusTimeline([], "KD-01", from, to)).toEqual([{ status: "no_data", from: from.toISOString(), to: to.toISOString(), minutes: 120 }]);
  });
});
