import ExcelJS from "exceljs";
import type { ImportBatch } from "@/lib/data/repository";
import { coreKey, sessionKey, soilKey, sptKey } from "@/lib/data/repository";
import type { Borehole, CoreRun, Crs, DrillSession, ImportMapping, Rig, RigStatus, Shift, SoilLayer, SptTest } from "@/lib/domain/types";
import { addDays, isIsoDate, todayBangkok } from "@/lib/util/dates";
import { round } from "@/lib/util/random";
import { type ColSpec, type SheetSpec, SHEETS, columnKeysFor, headerKey, normLabel, sheetMatches } from "./template";

export const MAX_DATA_ROWS = 50_000;
const HEADER_SCAN_ROWS = 10;
const MAX_ISSUES = 500;

export type Severity = "error" | "warning";

export interface RowIssue {
  sheet: string;
  row: number; // Excel row number (1-based, as shown in Excel)
  column?: string;
  severity: Severity;
  message: string;
}

export interface ParseContext {
  existingRigCodes: Set<string>;
  existingHoles: Map<string, { designDepth: number }>;
  today?: string;
  /** Column-mapping step (admin): worksheet per system sheet + source header per system column. */
  mapping?: ImportMapping;
}

/**
 * DECISIONS #3: structural problems (missing sheet / required column, unreadable file) reject
 * the whole file (accepted=false). Otherwise valid rows are imported and every bad row is
 * reported with sheet + Excel row + column + reason (rows with errors are not imported).
 */
export interface ParseResult {
  accepted: boolean;
  fileErrors: string[];
  issues: RowIssue[];
  batch: ImportBatch;
  counts: Record<SheetSpec["key"], number>;
  sheetsUsed: string[];
  sheetsIgnored: string[];
  rowsTotal: number;
  rowsOk: number;
  rowsError: number;
  /** Number of issues before truncation to MAX_ISSUES. */
  totalIssues: number;
}

type CellOut = { ok: true; value: unknown } | { ok: false; message: string };

const emptyBatch = (): ImportBatch => ({ rigs: [], boreholes: [], sessions: [], soilLayers: [], sptTests: [], coreRuns: [] });

export type SptValue = { n: number; refusal: boolean; raw?: string };

/** Parse + validate an .xlsx buffer (already passed checkUpload). Pure: no DB access. */
export async function parseWorkbook(buffer: ArrayBuffer | Uint8Array, ctx: ParseContext): Promise<ParseResult> {
  const result: ParseResult = {
    accepted: false,
    fileErrors: [],
    issues: [],
    batch: emptyBatch(),
    counts: { rigs: 0, boreholes: 0, sessions: 0, soil: 0, spt: 0, core: 0 },
    sheetsUsed: [],
    sheetsIgnored: [],
    rowsTotal: 0,
    rowsOk: 0,
    rowsError: 0,
    totalIssues: 0,
  };
  const wb = new ExcelJS.Workbook();
  try {
    const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    // ExcelJS types want a Node Buffer
    await wb.xlsx.load(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength) as unknown as ArrayBuffer);
  } catch {
    result.fileErrors.push("Không đọc được file .xlsx (file hỏng hoặc không đúng định dạng).");
    return result;
  }

  // Map visible worksheets to sheet specs.
  const matched = new Map<SheetSpec["key"], ExcelJS.Worksheet>();
  // Explicit sheet mapping first (admin column-mapping step), then the canonical names.
  const sheetMap = ctx.mapping?.sheets ?? {};
  for (const spec of SHEETS) {
    const want = sheetMap[spec.key];
    if (!want) continue;
    const ws = wb.worksheets.find((w) => w.name === want && (!w.state || w.state === "visible"));
    if (ws && ![...matched.values()].includes(ws)) matched.set(spec.key, ws);
  }
  for (const ws of wb.worksheets) {
    if ([...matched.values()].includes(ws)) continue;
    if (ws.state && ws.state !== "visible") {
      result.sheetsIgnored.push(`${ws.name} (ẩn)`);
      continue;
    }
    const spec = SHEETS.find((s) => !sheetMap[s.key] && sheetMatches(s, ws.name));
    if (!spec || matched.has(spec.key)) {
      result.sheetsIgnored.push(ws.name);
      continue;
    }
    matched.set(spec.key, ws);
  }
  const visibleNames = wb.worksheets.filter((w) => !w.state || w.state === "visible").map((w) => w.name);
  for (const spec of SHEETS) {
    if (spec.required && !matched.has(spec.key)) {
      result.fileErrors.push(`Thiếu sheet bắt buộc "${spec.name}". Các sheet có trong file: ${visibleNames.map((s) => `"${s}"`).join(", ") || "(không có)"}.`);
    }
  }
  if (result.fileErrors.length) return result;

  const today = ctx.today ?? todayBangkok();
  const rows: Partial<Record<SheetSpec["key"], { row: number; v: Record<string, unknown> }[]>> = {};
  /** Codes of rig/borehole rows that failed validation, so dependent rows don't cascade errors. */
  const invalidCodes: Record<"rigs" | "boreholes", Set<string>> = { rigs: new Set(), boreholes: new Set() };
  let totalRows = 0;

  for (const spec of SHEETS) {
    const ws = matched.get(spec.key);
    if (!ws) continue;
    const header = locateHeader(ws, spec, ctx.mapping?.columns?.[spec.key]);
    if ("error" in header) {
      result.fileErrors.push(header.error);
      continue;
    }
    result.sheetsUsed.push(ws.name);
    const out: { row: number; v: Record<string, unknown> }[] = [];
    const last = ws.actualRowCount > 0 ? ws.rowCount : 0;
    for (let r = header.row + 1; r <= last; r++) {
      const row = ws.getRow(r);
      const raw = new Map<string, unknown>();
      let blank = true;
      for (const [key, col] of header.cols) {
        const v = row.getCell(col).value;
        raw.set(key, v);
        if (!isBlank(v)) blank = false;
      }
      if (blank) continue;
      if (++totalRows > MAX_DATA_ROWS) {
        result.fileErrors.push(`File quá giới hạn ${MAX_DATA_ROWS.toLocaleString("vi-VN")} dòng dữ liệu. Hãy tách file.`);
        return result;
      }
      const v: Record<string, unknown> = {};
      let rowOk = true;
      for (const colSpec of spec.columns) {
        if (!header.cols.has(colSpec.key)) continue;
        const parsed = parseCell(raw.get(colSpec.key), colSpec);
        if (!parsed.ok) {
          result.issues.push({ sheet: ws.name, row: r, column: colSpec.header, severity: "error", message: parsed.message });
          rowOk = false;
        } else v[colSpec.key] = parsed.value;
      }
      if (rowOk) out.push({ row: r, v });
      else if ((spec.key === "boreholes" || spec.key === "rigs") && typeof v.code === "string") invalidCodes[spec.key].add(v.code);
    }
    rows[spec.key] = out;
  }
  if (result.fileErrors.length) return result;
  if (totalRows === 0) {
    result.fileErrors.push("File không có dữ liệu (chỉ có dòng tiêu đề). Không có gì được nhập.");
    return result;
  }

  /**
   * Provisional decision (lead 12:07, Q-XL6b): a duplicate upsert key inside ONE file rejects the
   * whole file; every duplicate is reported with both Excel row numbers.
   */
  const dupMessages: string[] = [];
  const firstDupRows = new Set<string>();
  const dupe = (sheet: string, firstRow: number, row: number, what: string, column?: string) => {
    // QA b18: issues[] lists BOTH rows of each duplicate pair (the first occurrence once).
    if (!firstDupRows.has(`${sheet}|${firstRow}|${column ?? ""}`)) {
      firstDupRows.add(`${sheet}|${firstRow}|${column ?? ""}`);
      issue(sheet, firstRow, `${what} bị trùng khoá ở dòng sau (lần xuất hiện đầu tiên, trùng với dòng ${row}).`, "error", column);
    }
    issue(sheet, row, `${what} trùng khoá với dòng ${firstRow} (dòng ${firstRow} và ${row}).`, "error", column);
    dupMessages.push(`Sheet "${sheet}": ${what} trùng khoá ở dòng ${firstRow} và dòng ${row}.`);
  };
  const issue = (sheet: string, row: number, message: string, severity: Severity = "error", column?: string) =>
    result.issues.push({ sheet, row, column, severity, message });
  const sheetName = (k: SheetSpec["key"]) => matched.get(k)?.name ?? k;
  let skippedDependent = 0;

  // --- Rigs (key: ma_may)
  const rigs = new Map<string, Rig>();
  const rigRow = new Map<string, number>();
  for (const { row, v } of rows.rigs ?? []) {
    const rig: Rig = {
      code: v.code as string,
      supplier: (v.supplier as string) ?? "",
      rigType: v.rigType as string | undefined,
      iotDeviceId: v.iotDeviceId as string | undefined,
      status: (v.status as RigStatus) ?? "idle",
    };
    const prev = rigs.get(rig.code);
    if (prev) {
      dupe(sheetName("rigs"), rigRow.get(rig.code)!, row, `Mã máy "${rig.code}"`, "ma_may");
      continue;
    }
    rigs.set(rig.code, rig);
    rigRow.set(rig.code, row);
  }
  const rigKnown = (code: string) => rigs.has(code) || ctx.existingRigCodes.has(code);

  // --- Boreholes (key: project + ma_ho)
  const holes = new Map<string, Borehole>();
  const holeRow = new Map<string, number>();
  for (const { row, v } of rows.boreholes ?? []) {
    const sh = sheetName("boreholes");
    const crs = (v.crs as Crs) ?? "WGS84";
    const x = v.x as number;
    const y = v.y as number;
    const b: Borehole = {
      code: v.code as string,
      crs,
      x,
      y,
      elevation: v.elevation != null ? round(v.elevation as number, 2) : undefined,
      designDepth: round(v.designDepth as number, 2),
      plannedStart: v.plannedStart as string | undefined,
      plannedEnd: v.plannedEnd as string | undefined,
      groundwaterDepth: v.groundwaterDepth != null ? round(v.groundwaterDepth as number, 2) : undefined,
      chainage: v.chainage as string | undefined,
      siteCode: v.siteCode as string | undefined,
    };
    if (crs === "WGS84") {
      if (Math.abs(x) > 1000 || Math.abs(y) > 1000) {
        issue(sh, row, `Toạ độ (${x}, ${y}) giống VN2000/UTM (mét) nhưng he_toa_do là WGS84. Ghi he_toa_do = VN2000 hoặc nhập độ thập phân.`, "error", "he_toa_do");
        invalidCodes.boreholes.add(b.code);
        continue;
      }
      if (y < -90 || y > 90 || x < -180 || x > 180) {
        const swapped = x >= -90 && x <= 90 && y >= -180 && y <= 180;
        issue(sh, row, `Toạ độ WGS84 ngoài phạm vi (x=kinh độ ${x}, y=vĩ độ ${y})${swapped ? " — có thể đã đảo x/y" : ""}.`, "error", y < -90 || y > 90 ? "y" : "x");
        invalidCodes.boreholes.add(b.code);
        continue;
      }
      b.lat = round(y, 7);
      b.lon = round(x, 7);
    } else {
      issue(sh, row, "Toạ độ VN2000 được lưu nguyên giá trị, CHƯA chuyển đổi sang WGS84 (MVP) — hố này chưa hiện trên bản đồ/geofence.", "warning", "he_toa_do");
    }
    if (b.plannedStart && b.plannedEnd && b.plannedEnd < b.plannedStart) {
      issue(sh, row, "Ngày kết thúc kế hoạch trước ngày bắt đầu.", "error", "ngay_ket_thuc_ke_hoach");
      invalidCodes.boreholes.add(b.code);
      continue;
    }
    const prev = holes.get(b.code);
    if (prev) {
      dupe(sh, holeRow.get(b.code)!, row, `Mã hố "${b.code}"`, "ma_ho");
      continue;
    }
    holes.set(b.code, b);
    holeRow.set(b.code, row);
  }
  const holeKnown = (code: string) => holes.has(code) || ctx.existingHoles.has(code);
  const designOf = (code: string) => holes.get(code)?.designDepth ?? ctx.existingHoles.get(code)?.designDepth;
  /** Returns true when the row should be skipped because its borehole row is itself invalid. */
  const dependsOnInvalidHole = (code: string) => {
    if (invalidCodes.boreholes.has(code) && !holes.has(code)) {
      skippedDependent++;
      return true;
    }
    return false;
  };

  // --- Drill sessions (key: project + ngay + ca + ma_may + ma_ho) + core % on the same row
  const sessions = new Map<string, Omit<DrillSession, "id">>();
  const sessionRow = new Map<string, number>();
  const cores = new Map<string, Omit<CoreRun, "id">>();
  const maxDate = addDays(today, 1);
  let dupSessions = 0;
  for (const { row, v } of rows.sessions ?? []) {
    const sh = sheetName("sessions");
    const s: Omit<DrillSession, "id"> = {
      date: v.date as string,
      shift: (v.shift as Shift) ?? "day",
      boreholeCode: v.boreholeCode as string,
      rigCode: v.rigCode as string,
      fromDepth: round(v.fromDepth as number, 2),
      toDepth: round(v.toDepth as number, 2),
      runHours: round(v.runHours as number, 2),
      downHours: round((v.downHours as number) ?? 0, 2),
      downReason: (v.downReason as string) || undefined,
    };
    if (dependsOnInvalidHole(s.boreholeCode)) continue;
    let bad = false;
    if (s.toDepth < s.fromDepth) {
      issue(sh, row, `"den_do_sau" (${s.toDepth} m) nhỏ hơn "tu_do_sau" (${s.fromDepth} m).`, "error", "den_do_sau");
      bad = true;
    }
    if (s.runHours + s.downHours > 24) {
      issue(sh, row, `Giờ chạy + giờ dừng = ${round(s.runHours + s.downHours, 2)} > 24 giờ.`, "error", "gio_chay");
      bad = true;
    }
    if (!holeKnown(s.boreholeCode)) {
      issue(sh, row, `Mã hố "${s.boreholeCode}" không có trong sheet Boreholes và chưa có trong hệ thống.`, "error", "ma_ho");
      bad = true;
    }
    if (!rigKnown(s.rigCode)) {
      issue(sh, row, `Mã máy "${s.rigCode}" không có trong sheet Rigs và chưa có trong hệ thống.`, "error", "ma_may");
      bad = true;
    }
    if (s.date < "2000-01-01") {
      issue(sh, row, `Ngày ${s.date} không hợp lệ.`, "error", "ngay");
      bad = true;
    }
    if (bad) continue;
    if (s.toDepth === s.fromDepth) issue(sh, row, `Ca khoan 0 m (từ = đến = ${s.fromDepth} m) — vẫn nhập, kiểm tra lại.`, "warning", "den_do_sau");
    if (s.date > maxDate) issue(sh, row, `Ngày ${s.date} ở tương lai — vẫn nhập, kiểm tra lại.`, "warning", "ngay");
    if (s.downHours > 0 && !s.downReason) issue(sh, row, "Có giờ dừng nhưng thiếu lý do dừng.", "warning", "ly_do_dung");
    const design = designOf(s.boreholeCode);
    if (design != null && s.toDepth > design) {
      issue(sh, row, `Độ sâu ${s.toDepth} m vượt thiết kế ${design} m — vẫn nhập và sẽ tạo cảnh báo.`, "warning", "den_do_sau");
    }
    const key = sessionKey(s);
    const prev = sessions.get(key);
    if (prev) {
      if (++dupSessions <= 50) dupe(sh, sessionRow.get(key)!, row, `Ca khoan (ngày ${s.date}, ca ${s.shift === "night" ? 2 : 1}, máy ${s.rigCode}, hố ${s.boreholeCode})`);
      continue;
    }
    sessions.set(key, s);
    sessionRow.set(key, row);
    if (v.recoveryPct != null) {
      if (s.toDepth > s.fromDepth) {
        const c = { boreholeCode: s.boreholeCode, fromDepth: s.fromDepth, toDepth: s.toDepth, recoveryPct: round(v.recoveryPct as number, 2), rqd: v.rqd != null ? round(v.rqd as number, 2) : null };
        if (c.rqd != null && c.rqd > c.recoveryPct) issue(sh, row, `RQD (${c.rqd}%) lớn hơn core recovery (${c.recoveryPct}%) — kiểm tra lại.`, "warning", "rqd_pct");
        cores.set(coreKey(c), c);
      }
    } else if (v.rqd != null) {
      issue(sh, row, "Có RQD nhưng thiếu core_recovery_pct — bỏ qua RQD.", "warning", "rqd_pct");
    }
  }
  if (dupSessions > 50) dupMessages.push(`Sheet "${sheetName("sessions")}": tổng cộng ${dupSessions} dòng ca khoan trùng khoá (chỉ liệt kê 50 dòng đầu).`);

  // --- Soil layers (key: ma_ho + tu_do_sau)
  const soil = new Map<string, Omit<SoilLayer, "id">>();
  const soilRow = new Map<string, number>();
  const sptRow = new Map<string, number>();
  const spts = new Map<string, Omit<SptTest, "id">>();
  for (const { row, v } of rows.soil ?? []) {
    const sh = sheetName("soil");
    const l: Omit<SoilLayer, "id"> = {
      boreholeCode: v.boreholeCode as string,
      fromDepth: round(v.fromDepth as number, 2),
      toDepth: round(v.toDepth as number, 2),
      description: v.description as string,
      layerCode: (v.layerCode as string) || undefined,
    };
    if (dependsOnInvalidHole(l.boreholeCode)) continue;
    let bad = false;
    if (l.toDepth <= l.fromDepth) {
      issue(sh, row, `"den_do_sau" (${l.toDepth} m) phải lớn hơn "tu_do_sau" (${l.fromDepth} m).`, "error", "den_do_sau");
      bad = true;
    }
    if (!holeKnown(l.boreholeCode)) {
      issue(sh, row, `Mã hố "${l.boreholeCode}" không tồn tại.`, "error", "ma_ho");
      bad = true;
    }
    if (bad) continue;
    if (soil.has(soilKey(l))) {
      dupe(sh, soilRow.get(soilKey(l))!, row, `Lớp đất (hố ${l.boreholeCode}, từ ${l.fromDepth} m)`, "tu_do_sau");
      continue;
    }
    soil.set(soilKey(l), l);
    soilRow.set(soilKey(l), row);
    const legacy = v.legacySpt as SptValue | undefined;
    if (legacy) spts.set(sptKey({ boreholeCode: l.boreholeCode, depth: l.fromDepth }), { boreholeCode: l.boreholeCode, depth: l.fromDepth, ...legacy });
  }

  // --- SPT (key: ma_ho + do_sau)
  for (const { row, v } of rows.spt ?? []) {
    const sh = sheetName("spt");
    const code = v.boreholeCode as string;
    if (dependsOnInvalidHole(code)) continue;
    if (!holeKnown(code)) {
      issue(sh, row, `Mã hố "${code}" không tồn tại.`, "error", "ma_ho");
      continue;
    }
    let val = v.n as SptValue | undefined;
    const n1 = (v.n1 as number | undefined) ?? null;
    const n2 = (v.n2 as number | undefined) ?? null;
    const n3 = (v.n3 as number | undefined) ?? null;
    if (!val) {
      if (n2 == null || n3 == null) {
        issue(sh, row, 'Thiếu "N" (hoặc n2 và n3 để tính N = n2 + n3).', "error", "N");
        continue;
      }
      const sum = n2 + n3;
      val = sum > 100 ? { n: 50, refusal: true, raw: `${n2}+${n3}` } : { n: sum, refusal: false };
    }
    const t: Omit<SptTest, "id"> = { boreholeCode: code, depth: round(v.depth as number, 2), n1, n2, n3, ...val, note: (v.note as string) || undefined };
    const design = designOf(code);
    if (design != null && t.depth > design + 5) issue(sh, row, `Độ sâu SPT ${t.depth} m sâu hơn thiết kế ${design} m.`, "warning", "do_sau");
    if (sptRow.has(sptKey(t))) {
      dupe(sh, sptRow.get(sptKey(t))!, row, `SPT (hố ${code}, độ sâu ${t.depth} m)`, "do_sau");
      continue;
    }
    spts.set(sptKey(t), t);
    sptRow.set(sptKey(t), row);
  }

  // --- Legacy core sheet (key: ma_ho + tu_do_sau)
  for (const { row, v } of rows.core ?? []) {
    const sh = sheetName("core");
    const c = {
      boreholeCode: v.boreholeCode as string,
      fromDepth: round(v.fromDepth as number, 2),
      toDepth: round(v.toDepth as number, 2),
      recoveryPct: round(v.recoveryPct as number, 2),
      rqd: v.rqd != null ? round(v.rqd as number, 2) : null,
    };
    if (dependsOnInvalidHole(c.boreholeCode)) continue;
    let bad = false;
    if (c.toDepth <= c.fromDepth) {
      issue(sh, row, `"den_do_sau" (${c.toDepth} m) phải lớn hơn "tu_do_sau" (${c.fromDepth} m).`, "error", "den_do_sau");
      bad = true;
    }
    if (!holeKnown(c.boreholeCode)) {
      issue(sh, row, `Mã hố "${c.boreholeCode}" không tồn tại.`, "error", "ma_ho");
      bad = true;
    }
    if (bad) continue;
    if (c.rqd != null && c.rqd > c.recoveryPct) issue(sh, row, `RQD (${c.rqd}%) lớn hơn core recovery (${c.recoveryPct}%) — kiểm tra lại.`, "warning", "rqd_pct");
    cores.set(coreKey(c), c);
  }

  if (skippedDependent > 0) {
    issue(sheetName("boreholes"), 0, `${skippedDependent} dòng ở các sheet khác thuộc hố khoan bị lỗi nên chưa nhập — sửa hố khoan rồi nhập lại.`, "warning");
  }

  result.batch = {
    rigs: [...rigs.values()],
    boreholes: [...holes.values()],
    sessions: [...sessions.values()],
    soilLayers: [...soil.values()],
    sptTests: [...spts.values()],
    coreRuns: [...cores.values()],
  };
  result.counts = { rigs: rigs.size, boreholes: holes.size, sessions: sessions.size, soil: soil.size, spt: spts.size, core: cores.size };
  const order = new Map(SHEETS.map((sp, i) => [matched.get(sp.key)?.name ?? sp.name, i]));
  result.issues.sort((x, y) => (x.sheet === y.sheet ? x.row - y.row : (order.get(x.sheet) ?? 99) - (order.get(y.sheet) ?? 99)));
  const errorRows = new Set(result.issues.filter((i) => i.severity === "error" && i.row > 0).map((i) => `${i.sheet}|${i.row}`));
  result.rowsTotal = totalRows;
  result.rowsError = errorRows.size + skippedDependent;
  result.rowsOk = Math.max(0, totalRows - result.rowsError);
  result.totalIssues = result.issues.length;
  if (result.issues.length > MAX_ISSUES) {
    result.issues = [...result.issues.filter((i) => i.severity === "error"), ...result.issues.filter((i) => i.severity === "warning")].slice(0, MAX_ISSUES);
  }
  if (dupMessages.length) {
    // Whole file rejected: nothing is imported (batch stays empty).
    result.fileErrors.push(`File có khoá trùng trong cùng một file (${dupMessages.length} chỗ) — sửa rồi nhập lại. Không có gì được nhập.`, ...dupMessages.slice(0, 51));
    result.batch = emptyBatch();
    result.counts = { rigs: 0, boreholes: 0, sessions: 0, soil: 0, spt: 0, core: 0 };
    return result;
  }
  result.accepted = true;
  return result;
}

function locateHeader(ws: ExcelJS.Worksheet, spec: SheetSpec, override?: Record<string, string>): { row: number; cols: Map<string, number> } | { error: string } {
  // Mapped columns: source header (trimmed, case-insensitive) -> system column key.
  const byOverride = new Map<string, string>();
  for (const [colKey, source] of Object.entries(override ?? {})) {
    if (source && spec.columns.some((c) => c.key === colKey)) byOverride.set(headerKey(source), colKey);
  }
  const overridden = new Set(byOverride.values());
  let best: { row: number; found: string[]; cols: Map<string, number>; dupes: string[] } | null = null;
  const scan = Math.min(HEADER_SCAN_ROWS, ws.rowCount);
  for (let r = 1; r <= scan; r++) {
    const row = ws.getRow(r);
    const cols = new Map<string, number>();
    const dupes: string[] = [];
    const found: string[] = [];
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const label = cellText(cell.value);
      if (!label) return;
      found.push(label);
      const k1 = headerKey(label);
      const k2 = normLabel(label);
      const mappedKey = byOverride.get(k1);
      const spec2 = mappedKey
        ? spec.columns.find((c) => c.key === mappedKey)
        : spec.columns.find((c) => {
            if (overridden.has(c.key)) return false; // this column is explicitly mapped to another header
            const keys = columnKeysFor(c);
            return keys.has(k1) || keys.has(k2);
          });
      if (!spec2) return;
      if (cols.has(spec2.key)) dupes.push(spec2.header);
      else cols.set(spec2.key, colNumber);
    });
    const requiredHit = spec.columns.filter((c) => c.required && cols.has(c.key)).length;
    if (!best || requiredHit > spec.columns.filter((c) => c.required && best!.cols.has(c.key)).length) best = { row: r, found, cols, dupes };
    if (requiredHit === spec.columns.filter((c) => c.required).length) {
      if (dupes.length) return { error: `Sheet "${ws.name}": cột "${dupes[0]}" xuất hiện nhiều lần ở dòng tiêu đề ${r} — không xác định được cột nào đúng.` };
      return { row: r, cols };
    }
  }
  if (!best || best.found.length === 0) return { error: `Sheet "${ws.name}" trống hoặc không có dòng tiêu đề.` };
  // A repeated header is the real problem (QA b19): say "duplicate column", not "missing column".
  if (best.dupes.length) {
    return { error: `Sheet "${ws.name}": cột ${best.dupes.map((d) => `"${d}"`).join(", ")} xuất hiện nhiều lần ở dòng tiêu đề ${best.row} (cột trùng) — không xác định được cột nào đúng.` };
  }
  const missing = spec.columns.filter((c) => c.required && !best!.cols.has(c.key)).map((c) => `"${c.header}"`);
  const dupNote = best.dupes.length ? ` Cột bị lặp: ${best.dupes.map((d) => `"${d}"`).join(", ")}.` : "";
  return {
    error: `Sheet "${ws.name}": thiếu cột bắt buộc ${missing.join(", ")}. Tiêu đề tìm thấy (dòng ${best.row}): ${best.found.map((f) => `"${f}"`).join(", ")}.${dupNote}`,
  };
}

function isBlank(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === "string") return v.trim() === "";
  if (typeof v === "object" && "richText" in (v as object)) return cellText(v) === "";
  return false;
}

/** Plain text of a cell value (rich text, hyperlinks, formulas with result). */
export function cellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("").trim();
    if ("text" in o) return cellText(o.text);
    if ("result" in o) return cellText(o.result);
  }
  return "";
}

/** Unwrap formula/hyperlink/rich-text objects into a primitive, or explain why it can't be. */
function unwrap(v: unknown): CellOut {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ("formula" in o || "sharedFormula" in o) {
      if (o.result === undefined || o.result === null) {
        return { ok: false, message: "Ô chứa công thức nhưng chưa có giá trị tính sẵn — hãy mở file bằng Excel, để tính xong rồi lưu lại." };
      }
      if (typeof o.result === "object" && o.result && "error" in (o.result as object)) return { ok: false, message: "Công thức bị lỗi trong Excel." };
      return { ok: true, value: o.result };
    }
    if ("error" in o) return { ok: false, message: `Ô bị lỗi Excel (${String(o.error)}).` };
    if (Array.isArray(o.richText) || "text" in o) return { ok: true, value: cellText(o) };
  }
  return { ok: true, value: v };
}

// ASCII control chars + bidi overrides (Trojan-source style text tricks).
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

export function parseCell(input: unknown, col: ColSpec): CellOut {
  if (col.type === "string" && input && typeof input === "object" && "formula" in (input as object)) {
    const o = input as { formula: string; result?: unknown };
    // Text columns keep a formula as inert text when Excel never computed it (CSV/formula-injection safe).
    if (o.result === undefined || o.result === null) input = `=${o.formula}`;
  }
  const u = unwrap(input);
  if (!u.ok) return u;
  const v = u.value;
  if (isBlank(v)) {
    if (col.required) return { ok: false, message: `Thiếu giá trị "${col.header}".` };
    return { ok: true, value: undefined };
  }
  switch (col.type) {
    case "string": {
      const s = String(v instanceof Date ? v.toISOString().slice(0, 10) : v).normalize("NFC").replace(CONTROL, "").trim();
      if (col.maxLen && s.length > col.maxLen) return { ok: false, message: `"${col.header}" quá dài (${s.length} ký tự, tối đa ${col.maxLen}).` };
      return { ok: true, value: s };
    }
    case "number":
    case "integer": {
      const n = toNumber(v);
      if (n === null) return { ok: false, message: `"${col.header}" phải là số (đang là "${truncate(String(v))}").` };
      if (col.type === "integer" && !Number.isInteger(n)) return { ok: false, message: `"${col.header}" phải là số nguyên (đang là ${n}).` };
      if (col.min !== undefined && (col.minExclusive ? n <= col.min : n < col.min)) {
        return { ok: false, message: `"${col.header}" phải ${col.minExclusive ? ">" : "≥"} ${col.min} (đang là ${n}).` };
      }
      if (col.max !== undefined && n > col.max) return { ok: false, message: `"${col.header}" phải ≤ ${col.max} (đang là ${n}).` };
      return { ok: true, value: n };
    }
    case "date": {
      const d = toIsoDate(v);
      if (!d) return { ok: false, message: `"${col.header}" không phải ngày hợp lệ (đang là "${truncate(String(v))}"; dùng dd/mm/yyyy hoặc yyyy-mm-dd).` };
      return { ok: true, value: d };
    }
    case "shift": {
      const n = normLabel(v);
      if (["1", "ca 1", "ngay", "day", "ca ngay", "sang"].includes(n)) return { ok: true, value: "day" };
      if (["2", "ca 2", "dem", "night", "ca dem", "toi"].includes(n)) return { ok: true, value: "night" };
      return { ok: false, message: `"${col.header}" phải là 1 hoặc 2 (đang là "${truncate(String(v))}").` };
    }
    case "crs": {
      const n = normLabel(v).replace(/\s/g, "");
      if (["wgs84", "wgs", "4326", "epsg4326"].includes(n)) return { ok: true, value: "WGS84" };
      if (["vn2000", "vn 2000"].includes(n)) return { ok: true, value: "VN2000" };
      return { ok: false, message: `"${col.header}" phải là WGS84 hoặc VN2000 (đang là "${truncate(String(v))}").` };
    }
    case "spt": {
      const r = parseSpt(v);
      if (!r) return { ok: false, message: `"${col.header}" không hợp lệ (đang là "${truncate(String(v))}"; dùng số nguyên 0–100, "R" hoặc dạng "50/15cm").` };
      return { ok: true, value: r };
    }
    case "rigStatus": {
      const map: Record<string, RigStatus> = {
        "dang khoan": "drilling", drilling: "drilling", "hoat dong": "drilling",
        "cho": "idle", idle: "idle", "nghi": "idle",
        "hong": "down", down: "down", "dung": "down",
        "di chuyen": "moving", moving: "moving",
        "mat ket noi": "offline", offline: "offline",
        "bao duong": "maintenance", "sua chua": "maintenance", maintenance: "maintenance",
      };
      const s = map[normLabel(v)];
      if (!s) return { ok: false, message: `"${col.header}" không hợp lệ (đang khoan / chờ / hỏng / di chuyển / mất kết nối / bảo dưỡng).` };
      return { ok: true, value: s };
    }
  }
}

/**
 * SPT N (DECISIONS #5): integer 0–100; "R"/"refusal"/"chối"/">50"/"50/15cm" => N=50, refusal=true,
 * raw text kept. Anything else (decimals, negatives, >100, words) is a row error, never 0/NaN.
 */
export function parseSpt(v: unknown): SptValue | null {
  if (typeof v === "number") {
    if (!Number.isInteger(v) || v < 0 || v > 100) return null;
    return { n: v, refusal: false };
  }
  if (typeof v !== "string") return null;
  const raw = v.normalize("NFC").trim();
  const n = normLabel(raw).replace(/\s/g, "");
  if (/^>\s*50$/.test(raw)) return { n: 50, refusal: true, raw };
  if (/^\d+$/.test(n)) return parseSpt(Number(n));
  if (["r", "refusal", "choi", "tc"].includes(n) || /^>\s*50$/.test(raw) || /^\d+\s*\/\s*\d+(\.\d+)?\s*(cm)?$/i.test(raw)) {
    return { n: 50, refusal: true, raw };
  }
  return null;
}

function truncate(s: string, n = 40): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    let s = v.trim().replace(/\s/g, "");
    if (/^-?\d+,\d+$/.test(s)) s = s.replace(",", "."); // Vietnamese decimal comma
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Dates: Excel date cells (ExcelJS gives a UTC Date of the wall-clock value -> take its
 * calendar date, never shift time zones), Excel serials, yyyy-mm-dd, dd/mm/yyyy (Vietnamese
 * order, never swapped to mm/dd), and ISO timestamps with an offset (converted to Bangkok date).
 */
export function toIsoDate(v: unknown): string | null {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 20000 || v > 80000) return null; // ~1954..2119
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  if (typeof v !== "string") return null;
  const s = v.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (m) {
    if (!m[4]) return isIsoDate(m[1]) ? m[1] : null; // local wall-clock time: keep the calendar date
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : todayBangkok(new Date(t));
  }
  return null;
}

function valid(y: number, mo: number, d: number): string | null {
  const s = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(s) ? s : null;
}
