import type ExcelJS from "exceljs";
import { parsePositionSheet, type PositionParseResult } from "./profiles/position";

export type ParsedProfile = PositionParseResult;

/** Dispatch each of the 12 sheets to its own profile. T3 covers the 3 position sheets. */
export function parsePositionProfiles(wb: ExcelJS.Workbook): PositionParseResult[] {
  const out: PositionParseResult[] = [];
  for (const ws of wb.worksheets) {
    const name = ws.name.toLowerCase();
    if (/chuyển vị đỉnh tường vây/.test(name)) {
      out.push(parsePositionSheet(ws, { typeCode: "prism", crs: "VN-2000" }));
    } else if (/móng cẩu tháp/.test(name)) {
      out.push(parsePositionSheet(ws, { typeCode: "crane_base", crs: "VN-2000" }));
    } else if (/văng chống/.test(name)) {
      out.push(parsePositionSheet(ws, { typeCode: "strut", crs: "local", localGrid: true }));
    }
  }
  return out;
}
