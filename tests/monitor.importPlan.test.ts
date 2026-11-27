import { describe, expect, it } from "vitest";
import { buildImportPlan, type ImportContext } from "../src/lib/monitor/importPlan";
import { parseWorkbook } from "../src/lib/ingest/parseWorkbook";
import { syntheticPositionWorkbook } from "./helpers/syntheticWorkbook";
import { syntheticOtherSheets } from "./helpers/syntheticOtherSheets";

const a = parseWorkbook(syntheticPositionWorkbook());
const b = parseWorkbook(syntheticOtherSheets());
const parsed = {
  profiles: [...a.profiles, ...b.profiles],
  skipped: [...a.skipped, ...b.skipped],
  unmatched: [...a.unmatched, ...b.unmatched],
};
const ctx: ImportContext = {
  projectId: "11111111-1111-4111-8111-111111111111",
  actor: "qa@synthetic.local",
  filename: "synthetic.xlsx",
  sha256: "a".repeat(64),
  sizeBytes: 1234,
  sheets: parsed.profiles.map((p) => ({ name: p.sheet, state: "visible", rowCount: p.rowsTotal, columnCount: 10 })),
};
const plan = buildImportPlan(parsed, ctx);

describe("T5: import plan (SYNTHETIC, no DB required)", () => {
  it("reaches every layer in one ordered statement list", () => {
    const all = plan.statements.map((s) => s.text).join("\n");
    for (const table of [
      "monitor.import_batch", "monitor.instrument", "monitor.control_point", "monitor.threshold_set",
      "monitor.survey_cycle", "monitor.meas_position", "monitor.meas_tilt", "monitor.meas_water",
      "monitor.meas_crack", "monitor.reference_value", "monitor.site_note",
      "monitor.derived", "monitor.derived_cycle", "monitor.audit_log",
    ]) expect(all).toContain(table);
    expect(plan.summary.derivedRows).toBeGreaterThan(0);
    expect(plan.summary.cycleRows).toBeGreaterThan(0);
  });

  it("expands every named placeholder and numbers parameters contiguously", () => {
    for (const s of plan.statements) {
      expect(s.text).not.toMatch(/\$(P|T|N|D|B|V|C|I)\b/);
      const indexes = [...s.text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
      if (indexes.length === 0) {
        expect(s.values).toHaveLength(0);
      } else {
        expect(Math.max(...indexes)).toBe(s.values.length);
      }
    }
  });

  it("computes Δ before writing derived rows and never writes raw client data", () => {
    const derived = plan.statements.filter((s) => /insert into monitor\.derived\s*\(/.test(s.text));
    expect(derived.length).toBe(plan.summary.derivedRows);
    expect(JSON.stringify(plan.statements)).not.toMatch(/NGUYỄN TRÃI|Coteccons|INC-01|NT-5/);
  });

  it("carries data-quality issues into the import batch summary", () => {
    expect(plan.summary.issues.some((i) => i.code === "DATE_IN_NUMBER_CELL")).toBe(true);
    expect(plan.summary.issues.some((i) => i.code === "NO_RAW_VALUE")).toBe(true);
  });
});
