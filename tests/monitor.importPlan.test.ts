import { describe, expect, it } from "vitest";
import { buildImportPlan, validateImportPlan, ImportPlanError, IMPORT_STATEMENT_BUDGET, type ImportContext } from "../src/lib/monitor/importPlan";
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
    const derived = plan.statements.filter((s) => /insert into monitor\.derived\b/.test(s.text) && !s.text.includes("derived_cycle"));
    expect(derived.length).toBeGreaterThan(0);
    expect(derived.length).toBeLessThan(plan.summary.derivedRows);
    expect(derived.every((s) => s.text.includes("unnest"))).toBe(true);
    expect(plan.statements.length).toBeLessThanOrEqual(IMPORT_STATEMENT_BUDGET);
    expect(JSON.stringify(plan.statements)).not.toMatch(/NGUYỄN TRÃI|Coteccons|INC-01|NT-5/);
  });

  it("refuses a per-row plan before any database write", () => {
    const bloated = {
      statements: Array.from({ length: IMPORT_STATEMENT_BUDGET + 1 }, () => ({ text: "insert into monitor.derived values ($1)", values: [1] })),
      summary: { rowsTotal: 0, rowsOk: 0, rowsError: 0, derivedRows: 29000, cycleRows: 0, issues: [] },
    };
    expect(() => validateImportPlan(bloated)).toThrow(ImportPlanError);
  });

  it("carries data-quality issues into the import batch summary", () => {
    expect(plan.summary.issues.some((i) => i.code === "DATE_IN_NUMBER_CELL")).toBe(true);
    expect(plan.summary.issues.some((i) => i.code === "NO_RAW_VALUE")).toBe(true);
  });
});
