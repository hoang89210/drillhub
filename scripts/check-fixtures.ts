/** Dev helper: run every QA fixture through the upload guard + parser and print the outcome. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkUpload } from "@/lib/ingest/fileGuard";
import { parseWorkbook } from "@/lib/ingest/excel";

const dir = process.argv[2] ?? "/workspace/drillhub-qa/fixtures/excel";
async function main() {
  for (const sub of ["valid", "broken"]) {
    for (const f of readdirSync(join(dir, sub)).sort()) {
      if (f.endsWith(".json")) continue;
      const bytes = new Uint8Array(readFileSync(join(dir, sub, f)));
      const t0 = Date.now();
      const g = checkUpload(f, bytes);
      if (g) {
        console.log(`${sub}/${f}: GUARD ${g.status} ${g.code} — ${g.message}`);
        continue;
      }
      const r = await parseWorkbook(bytes, { existingRigCodes: new Set(), existingHoles: new Map(), today: "2026-11-27" });
      const errs = r.issues.filter((i) => i.severity === "error");
      const warns = r.issues.filter((i) => i.severity === "warning");
      console.log(`${sub}/${f}: ${r.accepted ? `ACCEPT ok=${r.rowsOk} err=${r.rowsError}` : "REJECT"} ${Date.now() - t0}ms counts=${JSON.stringify(r.counts)} fileErrors=${JSON.stringify(r.fileErrors)}`);
      for (const i of [...errs, ...warns].slice(0, 12)) console.log(`   ${i.severity} ${i.sheet}!${i.row} [${i.column ?? ""}] ${i.message}`);
    }
  }
}
main();
