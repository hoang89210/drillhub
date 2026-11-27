import type ExcelJS from "exceljs";
import { parseCycleHeader, parseDateCell } from "./dates";
import { cellNumber, cellText, type ImportIssue, type ParsedCycle, type ParsedInstrument, type ParsedThreshold } from "./position";

export interface CrackReading {
  instrumentCode: string;
  cycleIndex: number;
  lengthMm?: number;
  widthMm?: number;
  elevationM?: number;
  method?: string;
  status: "ok" | "invalid";
  note?: string;
  cached?: { lengthBaseMm?: number; widthBaseMm?: number; lengthPrevMm?: number; widthPrevMm?: number };
  sourceRef: string;
}

export interface CrackParseResult {
  profile: "crack";
  sheet: string;
  typeCode: "crack_gauge" | "slab_crack";
  cycles: ParsedCycle[];
  instruments: ParsedInstrument[];
  thresholds: ParsedThreshold[];
  readings: CrackReading[];
  issues: ImportIssue[];
  rowsTotal: number; rowsOk: number; rowsError: number;
}

function finish(sheet: string, typeCode: CrackParseResult["typeCode"], cycles: ParsedCycle[],
  instruments: ParsedInstrument[], readings: CrackReading[], issues: ImportIssue[]): CrackParseResult {
  return {
    profile: "crack", sheet, typeCode, cycles, instruments, thresholds: [], readings, issues,
    rowsTotal: readings.length, rowsOk: readings.filter((r) => r.status === "ok").length,
    rowsError: readings.filter((r) => r.status !== "ok").length,
  };
}

/** Sheet 6 — wall cracks: VN1..VN4, coordinates in the header block. */
export function parseWallCrack(ws: ExcelJS.Worksheet): CrackParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const readings: CrackReading[] = [];
  const last = new Map<string, CrackReading>();

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const a = cellText(row.getCell(1));
    const code = cellText(row.getCell(2));
    const rowIndex = cellNumber(row.getCell(1));
    if (!cycles.length && rowIndex !== undefined && Number.isInteger(rowIndex) &&
      cellNumber(row.getCell(2)) !== undefined && cellNumber(row.getCell(3)) !== undefined) {
      instruments.push({
        code: `VN${rowIndex}`, xM: cellNumber(row.getCell(2)), yM: cellNumber(row.getCell(3)),
        crs: "VN-2000", sourceRef: `${sheet}!A${r}`,
      });
    }
    const header = parseCycleHeader(a);
    if (header) {
      const surveyedAt = header.surveyedAt ?? parseDateCell(row.getCell(2));
      if (surveyedAt && !cycles.some((c) => c.cycleNo === header.cycleNo && c.surveyedAt === surveyedAt)) {
        cycles.push({ index: cycles.length, cycleNo: header.cycleNo, label: `CK${header.cycleNo}`, surveyedAt, sourceRow: r });
      }
      continue;
    }
    if (!cycles.length || !/^VN\d+$/.test(code)) continue;
    if (!instruments.some((i) => i.code === code)) instruments.push({ code, crs: "VN-2000", sourceRef: `${sheet}!B${r}` });
    const reading: CrackReading = {
      instrumentCode: code, cycleIndex: cycles.length - 1,
      lengthMm: cellNumber(row.getCell(3)), widthMm: cellNumber(row.getCell(4)),
      status: "ok", note: cellText(row.getCell(9)) || undefined, sourceRef: `${sheet}!B${r}`,
      cached: {
        lengthBaseMm: cellNumber(row.getCell(5)), widthBaseMm: cellNumber(row.getCell(6)),
        lengthPrevMm: cellNumber(row.getCell(7)), widthPrevMm: cellNumber(row.getCell(8)),
      },
    };
    if (reading.lengthMm === undefined || reading.widthMm === undefined) reading.status = "invalid";
    const prev = last.get(code);
    if (prev && prev.lengthMm === reading.lengthMm && prev.widthMm === reading.widthMm) {
      issues.push({ sheet, row: r, column: "C", severity: "warning", code: "REPEATED_VALUES", message: `${code} số nứt giống hệt kỳ trước` });
    }
    if (reading.status === "ok") last.set(code, reading);
    readings.push(reading);
  }
  return finish(sheet, "crack_gauge", cycles, instruments, readings, issues);
}

/** Sheets 9/10 — slab crack log: no formulas, cycle is a string ('01'), date in the cycle header row. */
export function parseSlabCrack(ws: ExcelJS.Worksheet): CrackParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const readings: CrackReading[] = [];

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const a = cellText(row.getCell(1));
    const header = a.match(/^CHU\s*KỲ\s*(\d+)/i);
    if (header) {
      let surveyedAt: string | undefined;
      for (let k = 2; k <= 9; k++) {
        surveyedAt = parseDateCell(row.getCell(k));
        if (surveyedAt) break;
      }
      if (surveyedAt && !cycles.some((c) => c.cycleNo === Number(header[1]) && c.surveyedAt === surveyedAt)) {
        cycles.push({ index: cycles.length, cycleNo: Number(header[1]), label: `CK${header[1]}`, surveyedAt, sourceRow: r });
      }
      continue;
    }
    if (!cycles.length) continue;
    const code = cellText(row.getCell(2));
    if (!/B\d-VNS\d+/i.test(code)) continue;
    const locationDesc = cellText(row.getCell(3));
    if (!instruments.some((i) => i.code === code)) {
      instruments.push({ code, locationDesc, crs: "local", sourceRef: `${sheet}!B${r}` });
    }
    const reading: CrackReading = {
      instrumentCode: code, cycleIndex: cycles.length - 1,
      lengthMm: cellNumber(row.getCell(5)), widthMm: cellNumber(row.getCell(6)),
      elevationM: cellNumber(row.getCell(7)), method: cellText(row.getCell(8)) || undefined,
      status: "ok", note: cellText(row.getCell(9)) || undefined, sourceRef: `${sheet}!B${r}`,
    };
    if (reading.lengthMm === undefined || reading.widthMm === undefined) {
      reading.status = "invalid";
      issues.push({ sheet, row: r, column: "E", severity: "warning", code: "NO_MEASUREMENT", message: `${code} chưa có số đo` });
    }
    readings.push(reading);
  }
  return finish(sheet, "slab_crack", cycles, instruments, readings, issues);
}
