import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryRepository } from "@/lib/data/memory";
import type { DataSnapshot } from "@/lib/domain/types";
import { parseWorkbook } from "@/lib/ingest/excel";
import { MAX_UPLOAD_BYTES, checkUpload } from "@/lib/ingest/fileGuard";
import { holeDelays, holeProgress, plannedMetersOrNull } from "@/lib/metrics";
import { generateSnapshot } from "@/lib/sim/seed";
import { qaExists, qaJson, qaPath } from "./helpers";

type Entry = { file: string; expected: string; expected_row_errors?: { sheet: string; row?: number }[] };
const manifest = qaJson<{ files: Entry[] }>("excel", "manifest.json");
const TODAY = "2026-11-27";
const emptyCtx = () => ({ existingRigCodes: new Set<string>(), existingHoles: new Map<string, { designDepth: number }>(), today: TODAY });

function emptySnapshot(): DataSnapshot {
  const s = generateSnapshot({ asOf: TODAY });
  return { ...s, project: { ...s.project, startDate: "2026-11-20", endDate: "2026-11-30" }, rigs: [], boreholes: [], sessions: [], soilLayers: [], sptTests: [], coreRuns: [], iot: [] };
}

async function run(file: string) {
  const bytes = new Uint8Array(readFileSync(qaPath("excel", file)));
  const guard = checkUpload(path.basename(file), bytes);
  if (guard) return { guard, parsed: null };
  return { guard: null, parsed: await parseWorkbook(bytes, emptyCtx()) };
}

describe("QA Excel fixtures (manifest.json)", () => {
  for (const f of manifest.files) {
    const present = qaExists("excel", f.file);
    it.skipIf(!present)(`${f.file} => ${f.expected}`, async () => {
      const { guard, parsed } = await run(f.file);
      switch (f.expected) {
        case "accept":
        case "accept_upsert":
        case "accept_with_warning":
        case "accept_with_warnings":
        case "accept_text_inert":
          expect(guard).toBeNull();
          expect(parsed!.accepted).toBe(true);
          expect(parsed!.rowsOk).toBeGreaterThan(0);
          if (f.expected !== "accept_text_inert") expect(parsed!.issues.filter((i) => i.severity === "error")).toEqual([]);
          break;
        case "accept_or_row_errors":
        case "accept_or_clear_error":
        case "accept_or_clear_limit":
        case "accept_upsert_or_warn":
        case "reject_or_autodetect":
          if (guard) expect(guard.status).toBeLessThan(500);
          else if (!parsed!.accepted) expect(parsed!.fileErrors.length).toBeGreaterThan(0);
          break;
        case "reject_file":
        case "reject_or_zero_rows_warning":
          if (guard) expect([400, 413, 415]).toContain(guard.status);
          else {
            expect(parsed!.accepted).toBe(false);
            expect(parsed!.fileErrors.length).toBeGreaterThan(0);
          }
          break;
        case "reject_413":
        case "reject_413_or_graceful_limit":
        case "reject_gracefully":
          expect(guard).not.toBeNull();
          expect(guard!.status).toBe(413);
          break;
        case "partial_import": {
          expect(guard).toBeNull();
          expect(parsed!.accepted).toBe(true);
          expect(parsed!.rowsOk).toBeGreaterThan(0);
          const errs = parsed!.issues.filter((i) => i.severity === "error");
          for (const e of f.expected_row_errors ?? []) {
            if (e.row == null) continue;
            // zero-length session (b17 row 3) is a documented warning, not an error
            const hit = parsed!.issues.some((i) => i.sheet === e.sheet && i.row === e.row);
            expect(hit, `${e.sheet}!${e.row}`).toBe(true);
          }
          expect(errs.length).toBeGreaterThan(0);
          break;
        }
        default:
          throw new Error(`unmapped expectation ${f.expected}`);
      }
    });
  }

  it("upload over 4 MB => 413 before parsing (synthetic, b21 not in repo)", () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set([0x50, 0x4b, 0x03, 0x04]);
    expect(checkUpload("big.xlsx", big)?.status).toBe(413);
  });

  it("v13 VN2000: stored raw, no WGS84 point, warning 'chưa chuyển đổi'", async () => {
    const { parsed } = await run("valid/v13_vn2000_coords.xlsx");
    const vn = parsed!.batch.boreholes.filter((b) => b.crs === "VN2000");
    expect(vn.length).toBeGreaterThan(0);
    for (const b of vn) expect(b.lat).toBeUndefined();
    expect(parsed!.issues.some((i) => /CHƯA chuyển đổi/i.test(i.message))).toBe(true);
  });

  it("v14 SPT notations: R / 50/15cm => N=50 + refusal + raw", async () => {
    const { parsed } = await run("valid/v14_spt_notations_and_anomaly.xlsx");
    const ref = parsed!.batch.sptTests.filter((t) => t.refusal);
    expect(ref.length).toBeGreaterThan(0);
    for (const t of ref) {
      expect(t.n).toBe(50);
      expect(t.raw).toBeTruthy();
    }
  });
});

describe("import into the repository", () => {
  it("v01 KPIs match v01_expected_kpis.json and re-import (v12) creates no duplicates", async () => {
    const kpi = qaJson<any>("excel", "valid", "v01_expected_kpis.json");
    const repo = new MemoryRepository(emptySnapshot());
    const { parsed } = await run("valid/v01_basic.xlsx");
    const rec = { id: "b1", filename: "v01", createdAt: "x", uploadedBy: "t", rowsTotal: 0, rowsOk: 0, rowsError: 0, errors: [] };
    await repo.importBatch(parsed!.batch, rec);
    const snap = await repo.getSnapshot();
    const hp = holeProgress(snap.boreholes, snap.sessions, kpi.as_of);
    expect(hp.length).toBe(kpi.boreholes_total);
    expect(hp.filter((h) => h.status === "done").length).toBe(kpi.done);
    expect(hp.filter((h) => h.status === "in_progress").length).toBe(kpi.in_progress);
    expect(hp.filter((h) => h.status === "not_started").length).toBe(kpi.not_started);
    expect(snap.sessions.length).toBe(kpi.session_rows);
    expect(snap.rigs.length).toBe(kpi.rig_rows);
    const meters = snap.sessions.reduce((a, s) => a + (s.toDepth - s.fromDepth), 0);
    expect(meters).toBeCloseTo(kpi.actual_meters_total, 6);
    for (const [rig, m] of Object.entries(kpi.meters_per_rig as Record<string, number>)) {
      const got = snap.sessions.filter((s) => s.rigCode === rig).reduce((a, s) => a + (s.toDepth - s.fromDepth), 0);
      expect(got, rig).toBeCloseTo(m, 6);
    }
    const hd = new Map(holeDelays(snap, kpi.as_of).map((h) => [h.code, h]));
    for (const e of kpi.delay_per_borehole as { ma_ho: string; planned_m: number }[]) {
      const b = snap.boreholes.find((x) => x.code === e.ma_ho)!;
      expect(plannedMetersOrNull(b, snap, kpi.as_of), e.ma_ho).toBeCloseTo(e.planned_m, 6);
      expect(hd.has(e.ma_ho)).toBe(true);
    }

    const before = JSON.stringify(await repo.getSnapshot());
    const again = await run("valid/v12_same_as_v01_for_idempotency.xlsx");
    const res = await repo.importBatch(again.parsed!.batch, { ...rec, id: "b2" });
    const after = await repo.getSnapshot();
    expect(after.sessions.length).toBe(kpi.session_rows);
    expect(after.boreholes.length).toBe(kpi.boreholes_total);
    expect(after.soilLayers.length).toBe(kpi.soil_rows);
    expect(after.sptTests.length).toBe(kpi.spt_rows);
    expect(res.sessions.inserted).toBe(0);
    expect(JSON.stringify(after).length).toBe(before.length);
    expect((await repo.listImportBatches()).length).toBe(2);
  });

  it("rejected (structural) file leaves data unchanged", async () => {
    const repo = new MemoryRepository(emptySnapshot());
    const { parsed } = await run("broken/b14_missing_sheet.xlsx");
    expect(parsed!.accepted).toBe(false);
    expect(parsed!.batch.sessions.length + parsed!.batch.boreholes.length).toBe(0);
    expect((await repo.getSnapshot()).boreholes.length).toBe(0);
  });
});

describe("in-repo samples/ (SIMULATED)", () => {
  const ctx = () => {
    const s = generateSnapshot({ asOf: TODAY });
    return { existingRigCodes: new Set(s.rigs.map((r) => r.code)), existingHoles: new Map(s.boreholes.map((b) => [b.code, { designDepth: b.designDepth }])), today: TODAY };
  };
  it("sample imports cleanly", async () => {
    const r = await parseWorkbook(new Uint8Array(readFileSync("samples/drillhub_mau_gia_lap.xlsx")), ctx());
    expect(r.accepted).toBe(true);
    expect(r.rowsError).toBe(0);
    expect(r.counts.boreholes).toBe(4);
  });
  it("sample with errors reports them by Excel row", async () => {
    const r = await parseWorkbook(new Uint8Array(readFileSync("samples/drillhub_mau_co_loi_gia_lap.xlsx")), ctx());
    const errs = r.issues.filter((i) => i.severity === "error").map((i) => `${i.sheet}!${i.row}`);
    expect(errs).toEqual(expect.arrayContaining(["Boreholes!6", "DrillSessions!9", "DrillSessions!10", "DrillSessions!11", "SPT!24"]));
  });
});

describe("provisional decisions (lead 12:07)", () => {
  it("duplicate keys inside one file reject the file, listing both rows (b18)", async () => {
    const { parsed } = await run("broken/b18_duplicates_in_file.xlsx");
    expect(parsed!.accepted).toBe(false);
    expect(parsed!.fileErrors.join("\n")).toMatch(/dòng 2 và dòng 12/);
    expect(parsed!.batch.boreholes).toHaveLength(0);
  });
  it("SoilLayers / SPT sheets are optional; Rigs still required", async () => {
    const { parsed } = await run("broken/b14b_missing_rigs_sheet.xlsx");
    expect(parsed!.accepted).toBe(false);
    expect(parsed!.fileErrors).toHaveLength(1);
    expect(parsed!.fileErrors[0]).toMatch(/Thiếu sheet bắt buộc "Rigs"/);
  });
});

describe("QA PR2 #7 — b19 duplicate header", () => {
  it.skipIf(!qaExists("excel", "broken/b19_duplicate_header_names.xlsx"))("reports 'duplicate column', not 'missing column'", async () => {
    const { parsed } = await run("broken/b19_duplicate_header_names.xlsx");
    expect(parsed!.accepted).toBe(false);
    const msg = parsed!.fileErrors.join("\n");
    expect(msg).toMatch(/xuất hiện nhiều lần|cột trùng/);
    expect(msg).not.toMatch(/thiếu cột bắt buộc "Mã hố|thiếu cột bắt buộc "ma_ho/i);
  });
});
