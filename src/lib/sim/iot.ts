import type { DataSnapshot, IotReading } from "@/lib/domain/types";
import { round } from "@/lib/util/random";
import { DEMO_RIG_CODES } from "./seed";

/** Rigs that intentionally stay silent in the demo so the "mất dữ liệu IoT" alert is visible. */
export const DEMO_SILENT_RIGS = new Set(["KD-04"]);

/**
 * "Lazy tick" for SIMULATED IoT: generate readings every 10 min from each drilling rig's last
 * reading up to `now` (capped). Vercel Hobby cron runs once a day, so the simulator catches
 * up whenever data is read instead. Real vendor feeds replace this via the ingest endpoint.
 */
export function simulateIotTick(snap: DataSnapshot, now: Date, maxPerRig = 36): IotReading[] {
  const out: IotReading[] = [];
  for (const rig of snap.rigs) {
    // Only the seeded SIMULATED rigs tick; imported/real rigs must never get fake readings
    // (otherwise iot_silence never fires and geofence uses fake positions — QA PR2 bug 3).
    if (!DEMO_RIG_CODES.has(rig.code) || rig.status !== "drilling" || DEMO_SILENT_RIGS.has(rig.code)) continue;
    let last: IotReading | undefined;
    for (const r of snap.iot) if (r.rigCode === rig.code && (!last || r.ts > last.ts)) last = r;
    if (!last) continue;
    let t = Date.parse(last.ts) + 10 * 60_000;
    const start = Math.max(t, now.getTime() - maxPerRig * 10 * 60_000);
    t = start;
    let i = 0;
    while (t <= now.getTime() && i < maxPerRig) {
      const wobble = ((t / 60_000) % 7) / 7 - 0.5; // deterministic jitter
      out.push({
        rigCode: rig.code,
        ts: new Date(t).toISOString(),
        lat: round(last.lat + wobble * 0.00002, 6),
        lon: round(last.lon - wobble * 0.00002, 6),
        depth: last.depth != null ? round(last.depth + 0.1 * (i + 1), 1) : undefined,
        rop: round(0.6 + wobble * 0.4, 2),
        torque: round(2.5 + wobble, 2),
        pressure: round(32 + wobble * 10, 1),
        rpm: Math.round(280 + wobble * 100),
      });
      t += 10 * 60_000;
      i++;
    }
  }
  return out;
}
