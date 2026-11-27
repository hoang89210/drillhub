import "server-only";
import ExcelJS from "exceljs";
import { type GuardError, checkUpload } from "./fileGuard";

/**
 * Generic, format-agnostic workbook loader (import skeleton kept for M1's 12-sheet parser):
 * file guard (≤ 4 MB, .xlsx only, magic bytes, zip-bomb check) then exceljs (never the `xlsx` package).
 */
export interface SheetSummary {
  name: string;
  state: string;
  rowCount: number;
  columnCount: number;
}

export type LoadResult = { ok: true; workbook: ExcelJS.Workbook } | { ok: false; error: GuardError };

export async function loadWorkbook(filename: string, bytes: Uint8Array): Promise<LoadResult> {
  const guard = checkUpload(filename, bytes);
  if (guard) return { ok: false, error: guard };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as unknown as ArrayBuffer);
  } catch {
    return { ok: false, error: { status: 415, code: "UNREADABLE_XLSX", message: "Không đọc được file .xlsx (hỏng hoặc có mật khẩu)." } };
  }
  return { ok: true, workbook: wb };
}

export function summarizeWorkbook(wb: ExcelJS.Workbook): SheetSummary[] {
  return wb.worksheets.map((ws) => ({ name: ws.name, state: ws.state, rowCount: ws.actualRowCount, columnCount: ws.actualColumnCount }));
}
