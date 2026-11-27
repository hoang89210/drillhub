import ExcelJS from "exceljs";
import type { ImportMapping, ImportSheetKey } from "@/lib/domain/types";
import { cellText } from "./excel";
import { SHEETS, headerKey, normLabel } from "./template";

/**
 * Column-mapping step of the admin Excel import: read worksheet names + header rows of an
 * uploaded .xlsx (exceljs, no data validation) and suggest a mapping onto the template's
 * system sheets/columns. The user confirms/edits it; parseWorkbook() then applies it.
 */
export interface InspectedSheet {
  name: string;
  hidden: boolean;
  headerRow: number;
  headers: string[];
  sample: string[][];
  dataRows: number;
}

export interface InspectResult {
  sheets: InspectedSheet[];
  suggested: ImportMapping;
}

const MAX_SHEETS = 30;
const MAX_HEADERS = 80;

export async function inspectWorkbook(bytes: Uint8Array): Promise<InspectResult | { error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as unknown as ArrayBuffer);
  } catch {
    return { error: "Không đọc được file .xlsx (file hỏng hoặc không đúng định dạng)." };
  }
  const sheets: InspectedSheet[] = [];
  for (const ws of wb.worksheets.slice(0, MAX_SHEETS)) {
    // header row = the row with most non-empty text cells among the first 10
    let headerRow = 0;
    let headers: string[] = [];
    for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
      const vals: string[] = [];
      ws.getRow(r).eachCell({ includeEmpty: false }, (c) => {
        const t = cellText(c.value);
        if (t) vals.push(t);
      });
      if (vals.length > headers.length) {
        headers = vals;
        headerRow = r;
      }
    }
    const sample: string[][] = [];
    let dataRows = 0;
    if (headerRow) {
      const cols: number[] = [];
      ws.getRow(headerRow).eachCell({ includeEmpty: false }, (c, n) => {
        if (cellText(c.value)) cols.push(n);
      });
      for (let r = headerRow + 1; r <= ws.rowCount; r++) {
        const vals = cols.map((n) => cellText(ws.getRow(r).getCell(n).value));
        if (vals.every((v) => !v)) continue;
        dataRows++;
        if (sample.length < 3) sample.push(vals.map((v) => v.slice(0, 60)));
      }
    }
    sheets.push({ name: ws.name, hidden: !!ws.state && ws.state !== "visible", headerRow, headers: headers.slice(0, MAX_HEADERS).map((h) => h.slice(0, 100)), sample, dataRows });
  }
  return { sheets, suggested: suggestMapping(sheets) };
}

/** Exact template names first, then tolerant Vietnamese/English aliases (diacritics/units ignored). */
export function suggestMapping(sheets: Pick<InspectedSheet, "name" | "hidden" | "headers">[]): ImportMapping {
  const visible = sheets.filter((s) => !s.hidden);
  const out: Required<ImportMapping> = { sheets: {}, columns: {} };
  const used = new Set<string>();
  for (const spec of SHEETS) {
    const byExact = visible.find((s) => !used.has(s.name) && headerKey(s.name) === headerKey(spec.name));
    const byAlias = visible.find((s) => !used.has(s.name) && [spec.name, ...spec.aliases].map(normLabel).includes(normLabel(s.name)));
    const ws = byExact ?? byAlias;
    if (!ws) continue;
    used.add(ws.name);
    out.sheets[spec.key] = ws.name;
    const cols: Record<string, string> = {};
    const taken = new Set<string>();
    for (const col of spec.columns) {
      const exact = ws.headers.find((h) => !taken.has(h) && headerKey(h) === headerKey(col.header));
      const alias = ws.headers.find((h) => !taken.has(h) && [col.header, ...col.aliases, col.label ?? ""].filter(Boolean).map(normLabel).includes(normLabel(h)));
      const h = exact ?? alias;
      if (h) {
        taken.add(h);
        cols[col.key] = h;
      }
    }
    out.columns[spec.key] = cols;
  }
  return out;
}

const SHEET_KEYS = new Set<string>(SHEETS.map((s) => s.key));

/** Validate a mapping coming from the browser / a saved profile (shape + known keys + sizes). */
export function validateMapping(input: unknown): { ok: true; mapping: ImportMapping } | { ok: false; error: string } {
  if (input == null || input === "") return { ok: true, mapping: {} };
  let m: unknown = input;
  if (typeof input === "string") {
    if (input.length > 20_000) return { ok: false, error: "Mapping quá lớn." };
    try {
      m = JSON.parse(input);
    } catch {
      return { ok: false, error: "Mapping không phải JSON hợp lệ." };
    }
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) return { ok: false, error: "Mapping phải là object {sheets, columns}." };
  const src = m as { sheets?: unknown; columns?: unknown };
  const out: Required<ImportMapping> = { sheets: {}, columns: {} };
  const str = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100;
  if (src.sheets != null) {
    if (typeof src.sheets !== "object" || Array.isArray(src.sheets)) return { ok: false, error: "mapping.sheets phải là object." };
    for (const [k, v] of Object.entries(src.sheets as Record<string, unknown>)) {
      if (!SHEET_KEYS.has(k)) return { ok: false, error: `Sheet hệ thống không tồn tại: ${k}.` };
      if (v === "" || v == null) continue;
      if (!str(v)) return { ok: false, error: `Tên sheet nguồn không hợp lệ cho ${k}.` };
      out.sheets[k as ImportSheetKey] = v as string;
    }
  }
  if (src.columns != null) {
    if (typeof src.columns !== "object" || Array.isArray(src.columns)) return { ok: false, error: "mapping.columns phải là object." };
    for (const [k, cols] of Object.entries(src.columns as Record<string, unknown>)) {
      const spec = SHEETS.find((s) => s.key === k);
      if (!spec) return { ok: false, error: `Sheet hệ thống không tồn tại: ${k}.` };
      if (!cols || typeof cols !== "object" || Array.isArray(cols)) return { ok: false, error: `mapping.columns.${k} phải là object.` };
      const clean: Record<string, string> = {};
      const seen = new Map<string, string>();
      for (const [ck, v] of Object.entries(cols as Record<string, unknown>)) {
        if (!spec.columns.some((c) => c.key === ck)) return { ok: false, error: `Cột hệ thống không tồn tại: ${k}.${ck}.` };
        if (v === "" || v == null) continue;
        if (!str(v)) return { ok: false, error: `Tên cột nguồn không hợp lệ cho ${k}.${ck}.` };
        const hk = headerKey(v);
        if (seen.has(hk)) return { ok: false, error: `Cột nguồn "${v}" được gán cho cả ${seen.get(hk)} và ${ck} (sheet ${spec.name}).` };
        seen.set(hk, ck);
        clean[ck] = v as string;
      }
      out.columns[k as ImportSheetKey] = clean;
    }
  }
  return { ok: true, mapping: out };
}
