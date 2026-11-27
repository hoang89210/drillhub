import type ExcelJS from "exceljs";
import { parseDateCell } from "./dates";
import { cellNumber, cellText, type ImportIssue, type ParsedCycle, type ParsedInstrument, type ParsedThreshold } from "./position";

export interface WaterReading {
  instrumentCode: string;
  cycleIndex: number;
  depthFromTopM?: number;
  status: "ok" | "invalid";
  cachedWaterLevelM?: number;
  sourceRef: string;
}

export interface WaterParseResult {
  profile: "water";
  sheet: string;
  typeCode: "piezometer";
  cycles: ParsedCycle[];
  instruments: ParsedInstrument[];
  thresholds: ParsedThreshold[];
  readings: WaterReading[];
  issues: ImportIssue[];
  rowsTotal: number; rowsOk: number; rowsError: number;
}

/** Pipe-top elevation and site datum are hard-coded in Excel formulas: extract them, never copy. */
function pipeAttributes(cell: ExcelJS.Cell): { top?: number; offset?: number } {
  const v = cell.value;
  if (!v || typeof v !== "object" || !("formula" in v)) return {};
  const formula = String((v as { formula: unknown }).formula).replace(/^=/, "");
  const m = formula.match(/^\s*([\d.,]+)\s*-\s*([\d.,]+)\s*$/);
  if (!m) return {};
  return {
    top: Number(m[1].replace(",", ".")),
    offset: Number(m[2].replace(",", ".")),
  };
}

export function parseWater(ws: ExcelJS.Worksheet): WaterParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const readings: WaterReading[] = [];

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const code = cellText(row.getCell(4));
    if (!/^NN\d+$/.test(code)) continue;
    const cycleNo = cellNumber(row.getCell(1));
    const surveyedAt = parseDateCell(row.getCell(2));
    if (cycleNo !== undefined && surveyedAt) {
      let cycle = cycles.find((c) => c.cycleNo === cycleNo && c.surveyedAt === surveyedAt);
      if (!cycle) {
        cycle = { index: cycles.length, cycleNo, label: `CK${cycleNo}`, surveyedAt, sourceRow: r };
        cycles.push(cycle);
      }
    }
    if (!cycles.length) continue;
    const attrs = pipeAttributes(row.getCell(5));
    if (!instruments.some((i) => i.code === code)) {
      instruments.push({
        code, crs: "national", sourceRef: `${sheet}!D${r}`,
        pipeTopElevationM: attrs.top, siteDatumOffsetM: attrs.offset,
      });
    }
    const reading: WaterReading = {
      instrumentCode: code, cycleIndex: cycles.length - 1,
      depthFromTopM: cellNumber(row.getCell(7)),
      status: "ok", cachedWaterLevelM: cellNumber(row.getCell(9)),
      sourceRef: `${sheet}!D${r}`,
    };
    if (reading.depthFromTopM === undefined) {
      reading.status = "invalid";
      issues.push({
        sheet, row: r, column: "G", severity: "warning", code: "MISSING_READING",
        message: `${code} thiếu mực nước (ô trống)`,
      });
    }
    readings.push(reading);
  }
  return {
    profile: "water", sheet, typeCode: "piezometer", cycles, instruments, thresholds: [], readings, issues,
    rowsTotal: readings.length, rowsOk: readings.filter((x) => x.status === "ok").length,
    rowsError: readings.filter((x) => x.status !== "ok").length,
  };
}
