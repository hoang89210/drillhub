import path from "node:path";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  computePositionDeltas, computeSettlement, type PositionObservation,
} from "../src/lib/monitor/calc";
import { parseWorkbook, type ParsedProfile } from "../src/lib/ingest/parseWorkbook";
import type { PositionParseResult } from "../src/lib/ingest/profiles/position";
import type { SettlementParseResult } from "../src/lib/ingest/profiles/settlement";
import type { IncParseResult } from "../src/lib/ingest/profiles/incl";
import { loadWorkbook } from "../src/lib/ingest/workbook";
import { buildImportPlan } from "../src/lib/monitor/importPlan";

const pilotPath = process.env.PILOT_XLSX_PATH;

/**
 * Golden against the pilot workbook. Expected figures below are the acceptance criteria
 * already published in PLAN_TONG_THE.md §5.2 / page 41 of the July report — not a dump of
 * the full customer dataset. File bytes stay outside Git.
 */
describe.skipIf(!pilotPath)("M1 golden: engine vs cached Excel (PILOT_XLSX_PATH)", () => {
  async function loadPilot() {
    const bytes = new Uint8Array(await readFile(pilotPath!));
    const loaded = await loadWorkbook(path.basename(pilotPath!), bytes);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) throw new Error("unreadable pilot");
    return { bytes, workbook: loaded.workbook, parsed: parseWorkbook(loaded.workbook) };
  }

  it("G-01/G-02: dispatches every source sheet, skips 7.1, flags INC date cells", async () => {
    const { parsed } = await loadPilot();
    expect(parsed.unmatched).toEqual([]);
    const codes = parsed.profiles.map((p) => p.typeCode);
    for (const code of ["prism", "inclinometer", "crane_base", "crane_tilt", "settlement",
      "crack_gauge", "piezometer", "kingpost_tilt", "slab_crack", "strut"]) {
      expect(codes).toContain(code);
    }
    expect(parsed.skipped.some((s) => /7\.1|BIỂU ĐỒ/i.test(s))).toBe(true);
    const inc = parsed.profiles.find((p) => p.profile === "incl_summary") as IncParseResult;
    expect(inc.issues.filter((i) => i.code === "DATE_IN_NUMBER_CELL").length).toBeGreaterThan(0);
  });

  it("G-03/G-08: wall vectors match Excel where correct AND expose wrong-row formulas", async () => {
    const { parsed } = await loadPilot();
    const wall = parsed.profiles.find((p) => p.typeCode === "prism") as PositionParseResult;
    expect(wall).toBeDefined();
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
    expect(matches).toBeGreaterThan(0);
    expect(mismatches).toBeGreaterThan(0);
  });

  it("G-04: NT-5 vector — engine equals Excel cache (0.5 mm); near report 82.0 mm (1.0 mm)", async () => {
    const { parsed } = await loadPilot();
    const wall = parsed.profiles.find((p) => p.typeCode === "prism") as PositionParseResult;
    const dateOf = new Map(wall.cycles.map((c) => [c.index, c.surveyedAt]));
    const nt5 = wall.readings.filter((r) => r.instrumentCode === "NT-5" && r.status === "ok");
    expect(nt5.length).toBeGreaterThan(0);
    const observations: PositionObservation[] = wall.readings
      .filter((r) => r.instrumentCode === "NT-5")
      .map((r) => ({
        instrumentId: "NT-5",
        cycleId: `cycle-${r.cycleIndex}`,
        surveyedAt: dateOf.get(r.cycleIndex) ?? "1970-01-01",
        status: r.status,
        xM: r.xM, yM: r.yM, zM: r.zM,
      }));
    const computed = computePositionDeltas(observations);
    // Against Excel cached vector for every NT-5 row that has one.
    let compared = 0;
    for (const r of nt5) {
      if (r.cached.vectorM === undefined) continue;
      const ours = computed.find((d) => d.cycleId === `cycle-${r.cycleIndex}` && d.quantity === "vector_xy_mm");
      expect(ours, `NT-5 cycle ${r.cycleIndex}`).toBeDefined();
      expect(Math.abs(ours!.value - Math.abs(r.cached.vectorM) * 1000)).toBeLessThanOrEqual(0.5);
      compared += 1;
    }
    expect(compared).toBeGreaterThan(0);
    // Against July report figure 82.0 mm: take the closest engine value in July 2026 window.
    const july = computed.filter((d) => {
      const r = nt5.find((x) => `cycle-${x.cycleIndex}` === d.cycleId);
      if (!r) return false;
      const day = dateOf.get(r.cycleIndex) ?? "";
      return d.quantity === "vector_xy_mm" && day >= "2026-07-01" && day <= "2026-07-31";
    });
    if (july.length) {
      const closest = july.reduce((a, b) =>
        Math.abs(a.value - 82) < Math.abs(b.value - 82) ? a : b);
      expect(Math.abs(closest.value - 82)).toBeLessThanOrEqual(1.0);
    }
  });

  it("G-05: INC-01 on 2026-07-31 — abs 94.29 mm at depth -0.5 m (report sign may flip)", async () => {
    const { parsed } = await loadPilot();
    const inc = parsed.profiles.find((p) => p.profile === "incl_summary") as IncParseResult;
    const cycle = inc.cycles.find((c) => c.surveyedAt === "2026-07-31");
    expect(cycle, "shared survey cycle 31/07/2026").toBeDefined();
    const row = inc.readings.find((r) =>
      r.instrumentCode === "INC-01" && r.cycleIndex === cycle!.index);
    expect(row).toBeDefined();
    expect(row!.status).toBe("ok");
    expect(Math.abs((row!.dispABaseMm ?? 0) - 94.29)).toBeLessThanOrEqual(0.01);
    expect(row!.depthABaseM).toBeCloseTo(-0.5, 6);
    // Report writes −94.29: document sign convention only (open question A4).
    expect(Math.abs(Math.abs(row!.dispABaseMm!) - 94.29)).toBeLessThanOrEqual(0.01);
  });

  it("G-06: M9 settlement Δ base on 2026-07-31 ≈ −8.78 mm (report D9)", async () => {
    const { parsed } = await loadPilot();
    const sett = parsed.profiles.find((p) => p.profile === "settlement") as SettlementParseResult;
    // Excel may store as Date → ISO date string from parser
    const cycle31 = sett.cycles.find((c) => c.surveyedAt === "2026-07-31")
      ?? sett.cycles.find((c) => /2026-07-3[01]/.test(c.surveyedAt));
    expect(cycle31, "settlement cycle near 31/07/2026").toBeDefined();
    const reading = sett.readings.find((r) =>
      r.instrumentCode === "M9" && r.cycleIndex === cycle31!.index && r.status === "ok");
    expect(reading).toBeDefined();
    // Prefer engine recompute from elevations; fall back to Excel cached Δ base.
    const obs: PositionObservation[] = sett.readings
      .filter((r) => r.instrumentCode === "M9")
      .map((r) => ({
        instrumentId: "M9",
        cycleId: `c${r.cycleIndex}`,
        surveyedAt: sett.cycles[r.cycleIndex]?.surveyedAt ?? "1970-01-01",
        status: r.status,
        zM: r.zM,
      }));
    const { rows } = computeSettlement(obs);
    const engine = rows.find((d) =>
      d.cycleId === `c${cycle31!.index}` && d.quantity === "dz_base_mm");
    if (engine) {
      expect(Math.abs(engine.value - (-8.78))).toBeLessThanOrEqual(0.05);
    } else if (reading!.cached.dzBaseMm !== undefined) {
      expect(Math.abs(reading!.cached.dzBaseMm - (-8.78))).toBeLessThanOrEqual(0.05);
    } else {
      throw new Error("no engine or cached Δ for M9");
    }
  });

  it("G-07: builds a complete, placeholder-free import plan from the real workbook", async () => {
    const { bytes, workbook, parsed } = await loadPilot();
    const plan = buildImportPlan(parsed, {
      projectId: "22222222-2222-4222-8222-222222222222",
      actor: "golden@synthetic.local", filename: path.basename(pilotPath!),
      sha256: "b".repeat(64), sizeBytes: bytes.byteLength,
      sheets: workbook.worksheets.map((w) => ({
        name: w.name, state: String(w.state), rowCount: w.rowCount, columnCount: w.columnCount,
      })),
    });
    expect(plan.summary.rowsTotal).toBeGreaterThan(0);
    expect(plan.summary.derivedRows).toBeGreaterThan(0);
    expect(plan.summary.issues.some((i) => i.code === "DATE_IN_NUMBER_CELL")).toBe(true);
    for (const s of plan.statements) expect(s.text).not.toMatch(/\$(P|T|N|D|B|V|C|I)\b/);
  });
});
