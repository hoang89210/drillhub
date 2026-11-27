import path from "node:path";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { computePositionDeltas, type PositionObservation } from "../src/lib/monitor/calc";
import { parseWorkbook, type ParsedProfile } from "../src/lib/ingest/parseWorkbook";
import type { PositionParseResult } from "../src/lib/ingest/profiles/position";
import { loadWorkbook } from "../src/lib/ingest/workbook";
import { buildImportPlan } from "../src/lib/monitor/importPlan";

const pilotPath = process.env.PILOT_XLSX_PATH;

/**
 * Golden check against the customer's real workbook, run ONLY when PILOT_XLSX_PATH is set.
 * No client numbers are stored here: the expected values are read from Excel's own cached
 * formula cells, and mismatches are the known wrong-cell references we must detect.
 */
describe.skipIf(!pilotPath)("M1 golden: engine vs cached Excel (PILOT_XLSX_PATH)", () => {
  it("reproduces most cached vectors AND flags Excel formulas that point at the wrong row", async () => {
    const bytes = new Uint8Array(await readFile(pilotPath!));
    const loaded = await loadWorkbook(path.basename(pilotPath!), bytes);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const profiles = parseWorkbook(loaded.workbook);
    const wall = profiles.profiles.find((p) => p.typeCode === "prism") as PositionParseResult | undefined;
    expect(wall).toBeDefined();
    if (!wall) return;

    const dateOf = new Map(wall.cycles.map((c) => [c.index, c.surveyedAt]));
    const observations: PositionObservation[] = wall.readings.map((r) => ({
      instrumentId: r.instrumentCode,
      cycleId: `cycle-${r.cycleIndex}`,
      surveyedAt: dateOf.get(r.cycleIndex) ?? "1970-01-01",
      status: r.status,
      xM: r.xM, yM: r.yM, zM: r.zM,
    }));
    const computed = computePositionDeltas(observations);
    let matches = 0;
    let mismatches = 0;
    for (const r of wall.readings) {
      const cached = r.cached.vectorM;
      if (cached === undefined) continue;
      const ours = computed.find((d) => d.instrumentId === r.instrumentCode &&
        d.cycleId === `cycle-${r.cycleIndex}` && d.quantity === "vector_xy_mm");
      if (!ours) continue;
      if (Math.abs(ours.value - Math.abs(cached) * 1000) <= 0.5) matches += 1;
      else mismatches += 1;
    }
    // Both outcomes matter: the engine must agree with Excel where Excel is right,
    // and the diff must expose the known wrong-row formulas instead of copying them.
    expect(matches).toBeGreaterThan(0);
    expect(mismatches).toBeGreaterThan(0);
  });

  it("dispatches every source sheet and skips the chart sheet 7.1", async () => {
    const bytes = new Uint8Array(await readFile(pilotPath!));
    const loaded = await loadWorkbook(path.basename(pilotPath!), bytes);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const result = parseWorkbook(loaded.workbook);
    expect(result.unmatched).toEqual([]);
    const codes = result.profiles.map((p) => p.typeCode);
    for (const code of ["prism", "inclinometer", "crane_base", "crane_tilt", "settlement",
      "crack_gauge", "piezometer", "kingpost_tilt", "slab_crack", "strut"]) {
      expect(codes).toContain(code);
    }
    expect(result.profiles.filter((p) => p.profile === "crack").length).toBeGreaterThanOrEqual(2);
    // Sheet 2's corrupted cells must be flagged, not silently parsed as numbers.
    const inc = result.profiles.find((p) => p.profile === "incl_summary") as Extract<ParsedProfile, { profile: "incl_summary" }>;
    expect(inc.issues.some((i) => i.code === "DATE_IN_NUMBER_CELL")).toBe(true);
  });

  it("builds a complete, placeholder-free import plan from the real workbook", async () => {
    const bytes = new Uint8Array(await readFile(pilotPath!));
    const loaded = await loadWorkbook(path.basename(pilotPath!), bytes);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const parsed = parseWorkbook(loaded.workbook);
    const plan = buildImportPlan(parsed, {
      projectId: "22222222-2222-4222-8222-222222222222",
      actor: "golden@synthetic.local", filename: path.basename(pilotPath!),
      sha256: "b".repeat(64), sizeBytes: bytes.byteLength,
      sheets: loaded.workbook.worksheets.map((w) => ({ name: w.name, state: w.state, rowCount: w.rowCount, columnCount: w.columnCount })),
    });
    expect(plan.summary.rowsTotal).toBeGreaterThan(0);
    expect(plan.summary.derivedRows).toBeGreaterThan(0);
    for (const s of plan.statements) expect(s.text).not.toMatch(/\$(P|T|N|D|B|V|C|I)\b/);
  });
});
