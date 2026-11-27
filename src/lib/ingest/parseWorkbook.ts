import type ExcelJS from "exceljs";
import { parsePositionSheet, type PositionParseResult } from "./profiles/position";
import { parseIncSummary, type IncParseResult } from "./profiles/incl";
import { parseCraneTilt, parseKingpostTilt, type TiltParseResult } from "./profiles/tilt";
import { parseSettlement, type SettlementParseResult } from "./profiles/settlement";
import { parseWater, type WaterParseResult } from "./profiles/water";
import { parseSlabCrack, parseWallCrack, type CrackParseResult } from "./profiles/crack";

export type ParsedProfile =
  | PositionParseResult | IncParseResult | TiltParseResult
  | SettlementParseResult | WaterParseResult | CrackParseResult;

export interface WorkbookParseResult {
  profiles: ParsedProfile[];
  /** Sheet 7.1 is a chart fed from sheet 7; it must never be imported. */
  skipped: string[];
  unmatched: string[];
}

/** Dispatch every sheet to one profile. No sheet maps 1:1 to a DB table. */
export function parseWorkbook(wb: ExcelJS.Workbook): WorkbookParseResult {
  const profiles: ParsedProfile[] = [];
  const skipped: string[] = [];
  const unmatched: string[] = [];
  for (const ws of wb.worksheets) {
    const name = ws.name.toLowerCase();
    if (/chuyển vị đỉnh tường vây/.test(name)) {
      profiles.push(parsePositionSheet(ws, { typeCode: "prism", crs: "VN-2000" }));
    } else if (/chuyển dịch ngang/.test(name) && /inc/.test(name)) {
      profiles.push(parseIncSummary(ws));
    } else if (/móng cẩu tháp/.test(name)) {
      profiles.push(parsePositionSheet(ws, { typeCode: "crane_base", crs: "VN-2000" }));
    } else if (/nghiêng thân cẩu tháp/.test(name)) {
      profiles.push(parseCraneTilt(ws));
    } else if (/lún nền đường/.test(name)) {
      profiles.push(parseSettlement(ws));
    } else if (/văng chống/.test(name)) {
      profiles.push(parsePositionSheet(ws, { typeCode: "strut", crs: "local", localGrid: true }));
    } else if (/mực nước ngầm/.test(name)) {
      profiles.push(parseWater(ws));
    } else if (/biểu đồ mnn/.test(name)) {
      skipped.push(ws.name);
    } else if (/nghiêng kingpost/.test(name)) {
      profiles.push(parseKingpostTilt(ws));
    } else if (/vết nứt dầm sàn/.test(name)) {
      profiles.push(parseSlabCrack(ws));
    } else if (/vết nứt/.test(name)) {
      profiles.push(parseWallCrack(ws));
    } else {
      unmatched.push(ws.name);
    }
  }
  return { profiles, skipped, unmatched };
}

/** Backwards-compatible helper used by T3 callers/tests. */
export function parsePositionProfiles(wb: ExcelJS.Workbook): PositionParseResult[] {
  return parseWorkbook(wb).profiles.filter((p): p is PositionParseResult => p.profile === "position");
}
