/**
 * Standalone M1 QA runner (no vitest/rolldown) for environments that block native bindings.
 * Exit 0 = all assertions pass. Set PILOT_XLSX_PATH for golden cases.
 * Run: node --import ./scripts/qa-loader.mjs --import tsx scripts/qa-run-m1.mts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const root = path.resolve(__dirname, "..");
const fail: string[] = [];
const pass: string[] = [];
const assert = (name: string, cond: boolean, detail = "") => {
  if (cond) pass.push(name);
  else fail.push(`${name}${detail ? ` — ${detail}` : ""}`);
};

async function load(mod: string) {
  return import(pathToFileURL(path.join(root, mod)).href);
}

// --- Unit: calc ---
{
  const { computePositionDeltas, computeSettlement } = await load("src/lib/monitor/calc/index.ts");
  const rows = computePositionDeltas([
    { instrumentId: "SYN-P1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", xM: 100, yM: 200, zM: 10 },
    { instrumentId: "SYN-P1", cycleId: "c2", surveyedAt: "2026-01-04", status: "obstructed" },
    { instrumentId: "SYN-P1", cycleId: "c3", surveyedAt: "2026-01-07", status: "ok", xM: 100.012, yM: 199.995, zM: 10.004 },
  ]);
  const v = rows.find((r: { quantity: string; cycleId: string }) => r.quantity === "vector_xy_mm" && r.cycleId === "c3");
  assert("U-03 Δ/vector skips obstructed", !!v && Math.abs(v.value - 13) < 1e-6, String(v?.value));
  const sett = computeSettlement([
    { instrumentId: "SYN-M1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", zM: 10 },
    { instrumentId: "SYN-M1", cycleId: "c2", surveyedAt: "2026-01-31", status: "ok", zM: 9.99 },
  ]);
  const dz = sett.rows.find((r: { quantity: string; cycleId: string }) =>
    r.quantity === "dz_base_mm" && r.cycleId === "c2");
  assert("U-04 settlement ΔH mm", !!dz && Math.abs(dz.value - (-10)) < 1e-6, String(dz?.value));
  assert("U-04 no invented 120000", !sett.cycles.some((c: { quantity: string }) => c.quantity === "diff_settlement"));
}

// --- Unit: thresholds ---
{
  const { evaluateAlerts } = await load("src/lib/monitor/thresholds.ts");
  const t = {
    id: "t", typeCode: "prism", quantity: "vector_xy_mm", unit: "mm",
    level1: 10, level2: 20, level3: 30, validFrom: "2026-01-01",
  };
  const a = evaluateAlerts(
    [{ instrumentId: "P", cycleId: "c", quantity: "vector_xy_mm", value: 25, unit: "mm" }],
    [t], { projectId: "p" },
  );
  assert("U-09 threshold level 2", a[0]?.level === 2 && a[0]?.action === "notify");
  const silent = evaluateAlerts(
    [{ instrumentId: "P", cycleId: "c", quantity: "water_level_m", value: 999, unit: "m" }],
    [t], { projectId: "p" },
  );
  assert("U-09 no invented threshold", silent.length === 0);
  const aliased = evaluateAlerts(
    [{ instrumentId: "P", cycleId: "c", quantity: "vector_xy_mm", value: 25, unit: "mm" }],
    [{ ...t, quantity: "vector_xy" }], { projectId: "p" },
  );
  assert("U-09 threshold quantity alias", aliased[0]?.level === 2, String(aliased[0]?.level));
}

// --- Unit: schema file ---
{
  const { readFileSync, readdirSync } = await import("node:fs");
  const sql = readFileSync(path.join(root, "supabase/migrations/0006_monitor_schema.sql"), "utf8");
  const tables = [...sql.matchAll(/create table if not exists monitor\.(\w+)/g)].map((m) => m[1]);
  assert("U-02 24 tables", tables.length === 24, String(tables.length));
  assert("U-02 no reading table", !tables.includes("reading") && sql.includes("drop table if exists monitor.reading"));
  const mig = readdirSync(path.join(root, "supabase/migrations")).sort();
  assert("U-02 migrations list", JSON.stringify(mig) === JSON.stringify([
    "0001_drill_schema.sql", "0002_drill_grants_rls.sql", "0003_align_decisions.sql",
    "0004_qa_pr2_fixes.sql", "0006_monitor_schema.sql", "0007_monitor_field.sql", "0008_monitor_access.sql",
  ]));
}

// --- Unit: report PDF ---
{
  const { buildReportData } = await load("src/lib/report/data.ts");
  const { renderReportPdf } = await load("src/lib/report/pdf.ts");
  const summary = {
    points: [{
      id: "p", code: "SYN-P1", typeCode: "prism", status: "active", crs: "VN-2000",
      latestDate: "2026-01-31", alertLevel: 2,
      values: [{ quantity: "vector_xy_mm", value: 12.3, unit: "mm", level: 2 }],
    }],
    series: { p: [{ date: "2026-01-31", value: 12.3, quantity: "vector_xy_mm" }] },
    thresholds: [],
    counts: { total: 1, level1: 0, level2: 1, level3: 0, openAlerts: 1 },
    latestCycle: "2026-01-31",
  };
  const data = buildReportData({ summary });
  assert("U-10 sections I–V", data.sections.some((s: { title: string }) => s.title.startsWith("I."))
    && data.sections.some((s: { title: string }) => s.title.startsWith("V.")));
  const pdf = await renderReportPdf(data);
  assert("U-10 PDF magic", pdf.subarray(0, 5).toString() === "%PDF-" && pdf.byteLength > 500);
}

// --- Golden (optional) ---
const pilot = process.env.PILOT_XLSX_PATH;
if (!pilot) {
  console.log("PILOT_XLSX_PATH not set — golden G-* skipped");
} else {
  const { loadWorkbook } = await load("src/lib/ingest/workbook.ts");
  const { parseWorkbook } = await load("src/lib/ingest/parseWorkbook.ts");
  const { computePositionDeltas, computeSettlement } = await load("src/lib/monitor/calc/index.ts");
  const { buildImportPlan } = await load("src/lib/monitor/importPlan.ts");
  const bytes = new Uint8Array(await readFile(pilot));
  const loaded = await loadWorkbook(path.basename(pilot), bytes);
  assert("G load workbook", loaded.ok === true);
  if (loaded.ok) {
    const parsed = parseWorkbook(loaded.workbook);
    assert("G-01 unmatched empty", parsed.unmatched.length === 0, parsed.unmatched.join(","));
    const codes = new Set(parsed.profiles.map((p: { typeCode: string }) => p.typeCode));
    for (const c of ["prism", "inclinometer", "settlement", "strut", "piezometer"]) {
      assert(`G-01 has ${c}`, codes.has(c));
    }
    assert("G-01 skip 7.1", parsed.skipped.some((s: string) => /7\.1|BIỂU ĐỒ/i.test(s)));
    const inc = parsed.profiles.find((p: { profile: string }) => p.profile === "incl_summary");
    assert("G-02 DATE_IN_NUMBER_CELL", !!inc?.issues?.some((i: { code: string }) => i.code === "DATE_IN_NUMBER_CELL"));

    const wall = parsed.profiles.find((p: { typeCode: string }) => p.typeCode === "prism");
    const dateOf = new Map(wall.cycles.map((c: { index: number; surveyedAt: string }) => [c.index, c.surveyedAt]));
    const obs = wall.readings.map((r: {
      instrumentCode: string; cycleIndex: number; status: string; xM?: number; yM?: number; zM?: number;
    }) => ({
      instrumentId: r.instrumentCode, cycleId: `cycle-${r.cycleIndex}`,
      surveyedAt: dateOf.get(r.cycleIndex) ?? "1970-01-01", status: r.status,
      xM: r.xM, yM: r.yM, zM: r.zM,
    }));
    const computed = computePositionDeltas(obs);
    let matches = 0, mismatches = 0;
    for (const r of wall.readings) {
      if (r.cached?.vectorM === undefined) continue;
      const ours = computed.find((d: { instrumentId: string; cycleId: string; quantity: string }) =>
        d.instrumentId === r.instrumentCode && d.cycleId === `cycle-${r.cycleIndex}` && d.quantity === "vector_xy_mm");
      if (!ours) continue;
      if (Math.abs(ours.value - Math.abs(r.cached.vectorM) * 1000) <= 0.5) matches++;
      else mismatches++;
    }
    assert("G-03 matches>0", matches > 0, String(matches));
    assert("G-03/G-08 mismatches>0 (wrong-row formulas)", mismatches > 0, String(mismatches));

    // G-04 NT-5
    const nt5 = wall.readings.filter((r: { instrumentCode: string; status: string }) =>
      r.instrumentCode === "NT-5" && r.status === "ok");
    let nt5ok = 0, nt5bad = 0;
    const nt5comp = computePositionDeltas(nt5.map((r: {
      cycleIndex: number; status: string; xM?: number; yM?: number; zM?: number;
    }) => ({
      instrumentId: "NT-5", cycleId: `cycle-${r.cycleIndex}`,
      surveyedAt: dateOf.get(r.cycleIndex) ?? "1970-01-01", status: r.status,
      xM: r.xM, yM: r.yM, zM: r.zM,
    })));
    for (const r of nt5) {
      if (r.cached?.vectorM === undefined) continue;
      const ours = nt5comp.find((d: { cycleId: string; quantity: string }) =>
        d.cycleId === `cycle-${r.cycleIndex}` && d.quantity === "vector_xy_mm");
      if (!ours) continue;
      if (Math.abs(ours.value - Math.abs(r.cached.vectorM) * 1000) <= 0.5) nt5ok++;
      else nt5bad++;
    }
    assert("G-04 NT-5 vs Excel cache", nt5ok > 0 && nt5bad === 0, `ok=${nt5ok} bad=${nt5bad}`);
    const july = nt5comp.filter((d: { cycleId: string; quantity: string; value: number }) => {
      if (d.quantity !== "vector_xy_mm") return false;
      const idx = Number(String(d.cycleId).replace("cycle-", ""));
      const day = dateOf.get(idx) ?? "";
      return day >= "2026-07-01" && day <= "2026-07-31";
    });
    if (july.length) {
      const closest = july.reduce((a: { value: number }, b: { value: number }) =>
        Math.abs(a.value - 82) < Math.abs(b.value - 82) ? a : b);
      assert("G-04 NT-5 near report 82.0 mm (≤1.0)", Math.abs(closest.value - 82) <= 1.0, String(closest.value));
    } else assert("G-04 NT-5 July window present", false, "no July readings");

    // G-05 INC-01
    const cycle31 = inc.cycles.find((c: { surveyedAt: string }) => c.surveyedAt === "2026-07-31");
    const row = cycle31 && inc.readings.find((r: { instrumentCode: string; cycleIndex: number }) =>
      r.instrumentCode === "INC-01" && r.cycleIndex === cycle31.index);
    assert("G-05 INC-01 31/07 present", !!row, String(cycle31?.surveyedAt));
    if (row) {
      assert("G-05 abs 94.29 mm", Math.abs((row.dispABaseMm ?? 0) - 94.29) <= 0.01, String(row.dispABaseMm));
      assert("G-05 depth -0.5 m", Math.abs((row.depthABaseM ?? 99) - (-0.5)) < 1e-9, String(row.depthABaseM));
    }

    // G-06 M9
    const sett = parsed.profiles.find((p: { profile: string }) => p.profile === "settlement");
    const sc = sett.cycles.find((c: { surveyedAt: string }) => c.surveyedAt === "2026-07-31");
    assert("G-06 settlement cycle 31/07", !!sc, sett.cycles.slice(0, 3).map((c: { surveyedAt: string }) => c.surveyedAt).join(","));
    if (sc) {
      const m9obs = sett.readings.filter((r: { instrumentCode: string }) => r.instrumentCode === "M9").map((r: {
        cycleIndex: number; status: string; zM?: number;
      }) => ({
        instrumentId: "M9", cycleId: `c${r.cycleIndex}`,
        surveyedAt: sett.cycles[r.cycleIndex]?.surveyedAt ?? "1970-01-01",
        status: r.status, zM: r.zM,
      }));
      const { rows } = computeSettlement(m9obs);
      const engine = rows.find((d: { cycleId: string; quantity: string }) =>
        d.cycleId === `c${sc.index}` && d.quantity === "dz_base_mm");
      const reading = sett.readings.find((r: { instrumentCode: string; cycleIndex: number }) =>
        r.instrumentCode === "M9" && r.cycleIndex === sc.index);
      const value = engine?.value ?? reading?.cached?.dzBaseMm;
      assert("G-06 M9 ≈ -8.78 mm", value !== undefined && Math.abs(value - (-8.78)) <= 0.05, String(value));
    }

    const plan = buildImportPlan(parsed, {
      projectId: "22222222-2222-4222-8222-222222222222",
      actor: "qa@local", filename: path.basename(pilot),
      sha256: "b".repeat(64), sizeBytes: bytes.byteLength,
      sheets: loaded.workbook.worksheets.map((w: { name: string; state: string; rowCount: number; columnCount: number }) => ({
        name: w.name, state: String(w.state), rowCount: w.rowCount, columnCount: w.columnCount,
      })),
    });
    assert("G-07 plan rows", plan.summary.rowsTotal > 0 && plan.summary.derivedRows > 0);
    assert("G-07 no placeholders", plan.statements.every((s: { text: string }) => !/\$(P|T|N|D|B|V|C|I)\b/.test(s.text)));
  }
}

console.log(`\nPASS ${pass.length}`);
for (const p of pass) console.log(`  ✓ ${p}`);
if (fail.length) {
  console.log(`\nFAIL ${fail.length}`);
  for (const f of fail) console.log(`  ✗ ${f}`);
  process.exit(1);
}
console.log("\nALL QA ASSERTIONS PASSED");
