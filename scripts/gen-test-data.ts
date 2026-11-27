/**
 * Regenerate test-data/ from the SIMULATED Hanoi Metro Line 5 seed (deterministic for a fixed date).
 * Usage: npx tsx --tsconfig tsconfig.json scripts/gen-test-data.ts [2026-11-27]
 * Synthetic only: no secrets, no passwords, no hashes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { generateSnapshot } from "@/lib/sim/seed";
import { buildTestData } from "@/lib/sim/testData";

const asOf = process.argv[2] ?? "2026-11-27";
const now = new Date(`${asOf}T10:00:00Z`); // 17:00 Asia/Bangkok
async function main() {
  const snap = generateSnapshot({ asOf, now });
  const d = await buildTestData(snap);
  for (const dir of ["excel", "iot", "geofence"]) mkdirSync(`test-data/${dir}`, { recursive: true });
  writeFileSync("test-data/excel/hanoi-metro-l5_ho-khoan-core-log_day-du.xlsx", d.full);
  writeFileSync("test-data/excel/hanoi-metro-l5_ca-khoan-hang-ngay.xlsx", d.sessionsOnly);
  writeFileSync("test-data/iot/readings_48h.csv", d.csv);
  for (const [dev, p] of Object.entries(d.payloads)) writeFileSync(`test-data/iot/payload_${dev}.json`, `${JSON.stringify(p, null, 2)}\n`);
  if (d.vendor) writeFileSync("test-data/iot/payload_vendor-format_DEV-KD01.json", `${JSON.stringify(d.vendor, null, 2)}\n`);
  writeFileSync("test-data/geofence/hanoi-metro-l5_geofence.geojson", `${JSON.stringify(d.geofence, null, 2)}\n`);
  console.log("test-data written for", asOf, d.counts);
}
main();
