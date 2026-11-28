import type ExcelJS from "exceljs";
import type { ManualReading } from "./manualEntry";

export interface ExcelReading extends Omit<ManualReading, "instrumentId"> { code: string }
export interface ExcelParseResult { readings: ExcelReading[]; skipped: number; headers: string[] }

const norm = (v: unknown) => String(v ?? "").replace(/đ/g,"d").replace(/Đ/g,"D").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]/g, "").trim();

const ALIASES: Record<string, string[]> = {
  code: ["code", "madiem", "madim", "diem", "point", "id", "ma"],
  xM: ["x", "xm"], yM: ["y", "ym"],
  zM: ["z", "zm", "caodo", "h", "hm", "elevation", "caodom"],
  dUpperMm: ["dtrend", "dtreng", "duppermm", "dupper", "dtren"],
  dLowerMm: ["dduoi", "dlowermm", "dlower", "dduoi"],
  hUpper: ["hupper", "htren"], hLower: ["hlower", "hduoi"],
  depthFromTopM: ["mucnuoc", "depthfromtopm", "depth", "sau"],
  lengthMm: ["dai", "lengthmm", "length", "chieudai"],
  widthMm: ["rong", "widthmm", "width", "chieurong"],
  elevationM: ["caodo", "elevationm", "elevation"],
  note: ["note", "ghichu", "ghi chu"],
  status: ["status", "trangthai", "trang thai"],
};

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  if (typeof v === "object" && v !== null && "text" in v) return num((v as { text: string }).text);
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "."));
  return Number.isFinite(n) ? n : undefined;
};

/** Parse a flat measurement sheet: one point per row, header row with codes and value columns. */
export function parseEntrySheet(wb: ExcelJS.Workbook, sheetName?: string): ExcelParseResult {
  const ws = sheetName && wb.getWorksheet(sheetName) ? wb.getWorksheet(sheetName)! : wb.worksheets[0];
  if (!ws) return { readings: [], skipped: 0, headers: [] };
  const rows: ExcelJS.Row[] = [];
  ws.eachRow({ includeEmpty: false }, (row) => rows.push(row));
  if (rows.length === 0) return { readings: [], skipped: 0, headers: [] };

  // Find the header row: the first row containing a point-code column.
  let headerIndex = rows.findIndex((r) =>
    (r.values as unknown[]).some((v) => ALIASES.code.some((a) => norm(v) === a || norm(v).includes(a)) && norm(v).length > 0),
  );
  if (headerIndex < 0) headerIndex = 0;
  const headerRow = rows[headerIndex];
  const headers = (headerRow.values as unknown[]).map((v) => norm(v));
  const colOf = (field: string): number | undefined => {
    const aliases = ALIASES[field] ?? [];
    const i = headers.findIndex((h) => h && aliases.some((a) => h === a || h.startsWith(a)));
    return i > 0 ? i : undefined;
  };
  const cols = Object.fromEntries(Object.keys(ALIASES).map((f) => [f, colOf(f)])) as Record<string, number | undefined>;
  const cell = (row: ExcelJS.Row, field: string) => {
    const c = cols[field];
    return c ? row.getCell(c).value : undefined;
  };

  const readings: ExcelReading[] = [];
  let skipped = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const codeRaw = cell(row, "code") ?? row.getCell(1).value;
    const code = String(codeRaw ?? "").trim();
    if (!code) { skipped += 1; continue; }
    const statusRaw = norm(cell(row, "status"));
    const status = statusRaw === "obstructed" || statusRaw === "notmeasured" || statusRaw === "invalid" || statusRaw === "vướng"
      ? statusRaw === "obstructed" ? "obstructed" : statusRaw === "notmeasured" ? "not_measured" : "invalid"
      : "ok";
    readings.push({
      code,
      xM: num(cell(row, "xM")), yM: num(cell(row, "yM")), zM: num(cell(row, "zM")),
      dUpperMm: num(cell(row, "dUpperMm")), dLowerMm: num(cell(row, "dLowerMm")),
      hUpper: num(cell(row, "hUpper")), hLower: num(cell(row, "hLower")),
      depthFromTopM: num(cell(row, "depthFromTopM")),
      lengthMm: num(cell(row, "lengthMm")), widthMm: num(cell(row, "widthMm")),
      elevationM: num(cell(row, "elevationM")),
      note: cell(row, "note") ? String(cell(row, "note")) : undefined,
      status,
    });
  }
  return { readings, skipped, headers: headers.filter(Boolean) };
}
