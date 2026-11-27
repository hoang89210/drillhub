/** Regenerate samples/*.xlsx (SIMULATED data). Usage: npm run samples [-- 2026-11-27] */
import { writeFileSync } from "node:fs";
import { buildSampleWorkbook } from "@/lib/ingest/sampleWorkbook";

const asOf = process.argv[2] ?? "2026-11-27";
async function main() {
  writeFileSync("samples/drillhub_mau_gia_lap.xlsx", await buildSampleWorkbook({ asOf }));
  writeFileSync("samples/drillhub_mau_co_loi_gia_lap.xlsx", await buildSampleWorkbook({ asOf, withErrors: true }));
  console.log("samples written for", asOf);
}
main();
