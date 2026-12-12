import { describe, expect, it } from "vitest";
import { parseAcf } from "../src/lib/ingest/acf";
import { mergeBaseline, parseBaselineSheet } from "../src/lib/monitor/baselineExcel";
import { buildReportRaw, editFormula, editRaw, readingToSheet, recompute, rowsFromProbe } from "../src/lib/monitor/inclSheet";
import ExcelJS from "exceljs";
import { buildInclSheetPlan } from "../src/lib/monitor/inclSheetPlan";

const acf = `Site / Hole = SYN-1,,,,,,
Initial Date/Time = 2026-01-02 08:00:00,,,,,,
,,,,,,
Data1 = 2026-01-02 08:00:00,,,,,,
Depth, A0,A180, B0, B180,Checksum A,Checksum B
0.5,1.00,-0.50,0.25,-0.10,0.50,0.15
1.0,2.00,-1.00,0.00,0.00,1.00,0.00
1.5,1.00,-1.00,0.00,0.00,9.00,0.00
`;

describe("inclinometer .acf sheet", () => {
  it("parses hole, date and warns on a bad checksum without dropping the row", () => {
    const parsed = parseAcf(acf);
    expect(parsed.hole).toBe("SYN-1");
    expect(parsed.surveyedAt).toBe("2026-01-02");
    expect(parsed.readings).toHaveLength(3);
    expect(parsed.readings[2].checksumAOk).toBe(false);
    expect(parsed.warnings.some((w) => w.includes("1.5"))).toBe(true);
    const demo = parseAcf("Depth, A0,A180, B0, B180, A Checksum B Checksum,\n0.5,13.30,-12.57,-5.54,5.97,0.73,0.43\n");
    expect(demo.readings[0]).toMatchObject({ depthM: 0.5, a0: 13.3, a180: -12.57, b0: -5.54, b180: 5.97 });
    const loaded = rowsFromProbe(demo.readings);
    expect(loaded[0].depth).toBe(0.5);
    expect(loaded[0].elevation).toBe(0.5);
    expect(loaded[0].b180).toBe(readingToSheet(5.97));
  });

  it("converts probe readings with the workbook factor and keeps the first cycle at zero", () => {
    expect(readingToSheet(1)).toBe(40);
    expect(readingToSheet(-0.5)).toBe(-20);
    const seeded = rowsFromProbe(parseAcf(acf).readings);
    const sheet = recompute(seeded, { factor: 80, baseline: [] });
    const top = sheet.rows[0];
    expect(top.depth).toBe(0.5);
    expect(top.elevation).toBe(0.5);
    expect(top.a0).toBe(40);
    expect(top.a180).toBe(-20);
    expect(top.incA).toBe(0);
    expect(top.cumA).toBe(0);
    expect(top.sumA).toBe(20);
    expect(sheet.avgA).toBeCloseTo((20 + 40 + 0) / 3);
  });

  it("subtracts the first-cycle diff and accumulates from the toe upward", () => {
    const seeded = rowsFromProbe([
      { depthM: 0.5, a0: 2, a180: -1, b0: 0, b180: 0 },
      { depthM: 1.0, a0: 2, a180: -1, b0: 0, b180: 0 },
    ]);
    const sheet = recompute(seeded, {
      factor: 80,
      pipeTopM: 10,
      baseline: [{ depth: 0.5, diffA: 40, diffB: 0 }, { depth: 1, diffA: 40, diffB: 0 }],
    });
    const shallow = sheet.rows[0];
    const deep = sheet.rows[1];
    // reading 2 → 80, -1 → -40, diff 120; baseline diff 40; inc = 80/80 = 1
    expect(deep.incA).toBe(1);
    expect(deep.cumA).toBe(1);
    expect(shallow.cumA).toBe(2);
    expect(shallow.elevation).toBe(0.5);
  });

  it("keeps a hand-edited formula until the raw cell on that row changes", () => {
    const seeded = recompute(rowsFromProbe([{ depthM: 0.5, a0: 1, a180: -0.5, b0: 0, b180: 0 }]), { factor: 80, baseline: [] });
    const locked = editFormula(seeded.rows, 0, "incA", 7, { factor: 80, baseline: [] });
    expect(locked.rows[0].incA).toBe(7);
    const cleared = editRaw(locked.rows, 0, "a0", 80, { factor: 80, baseline: [] });
    expect(cleared.rows[0].incA).toBe(0);
    expect(cleared.rows[0].a0).toBe(80);
  });

  it("builds the light report from raw readings and the chosen baseline date", () => {
    const view = [
      { depth: -0.5, elevation: 9.5, a0: 80, a180: -40, b0: 10, b180: -10 },
      { depth: -1, elevation: 9, a0: 80, a180: -40, b0: 0, b180: 0 },
    ];
    const baseline = [
      { depth: -0.5, diffA: 60, diffB: 0 },
      { depth: -1, diffA: 60, diffB: 0 },
    ];
    const previous = [
      { depth: -0.5, a0: 40, a180: -20, b0: 0, b180: 0 },
      { depth: -1, a0: 40, a180: -20, b0: 0, b180: 0 },
    ];
    const rows = buildReportRaw({ view, baseline, previous, sameAsBaseline: false, factor: 80 });
    expect(rows[0].depth).toBe(-0.5);
    expect(rows[0].incA).not.toBeNull();
    expect(rows[1].incA).not.toBeNull();
    expect(rows[0].a0).toBe(80);
    expect(rows[1].incA).toBe(0.75);
    expect(rows[0].cumA).toBe(1.5);
    expect(rows[0].prevA).toBe(1.5);
    const origin = buildReportRaw({
      view: previous.map((r) => ({ ...r, elevation: null })),
      baseline, previous: null, sameAsBaseline: true, factor: 80,
    });
    expect(origin[0].incA).toBe(0);
    expect(origin[0].cumA).toBe(0);
    expect(origin[0].prevA).toBeNull();
  });

  it("fills kỳ đầu from an Excel depth plus A0/A180/B0/B180 sheet", () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("ky dau");
    ws.addRow(["Depth", "A_0", "A_180", "B_0", "B_180"]);
    ws.addRow([0.5, -616, 635, 240, -232]);
    ws.addRow([-1, -660, 684, 347, -336]);
    const parsed = parseBaselineSheet(ws);
    expect(parsed[0]).toEqual({ depth: 0.5, diffA: -616 - 635, diffB: 240 - -232 });
    const merged = mergeBaseline([{ depth: 0.5, diffA: null, diffB: null }, { depth: 1, diffA: null, diffB: null }], parsed);
    expect(merged[0].diffA).toBe(-1251);
    expect(merged[1].diffB).toBe(347 - -336);
  });

  it("saves the sheet in a handful of statements, not one insert per cell", () => {
    const sheet = recompute(rowsFromProbe(parseAcf(acf).readings), { factor: 80, baseline: [] });
    const plan = buildInclSheetPlan({
      projectId: "11111111-1111-4111-8111-111111111111",
      instrumentId: "22222222-2222-4222-8222-222222222222",
      cycleNo: 1, surveyedAt: "2026-01-02", actor: "qa@synthetic.local", factor: 80,
      avgA: sheet.avgA, avgB: sheet.avgB, rows: sheet.rows,
    });
    expect(plan.statements.length).toBeLessThanOrEqual(4);
    expect(plan.statements.some((s) => s.text.includes("monitor.meas_incl"))).toBe(true);
    expect(plan.statements.some((s) => s.text.includes("unnest"))).toBe(true);
    expect(JSON.stringify(plan.statements)).not.toMatch(/13\.30|B5:1/);
  });
});
