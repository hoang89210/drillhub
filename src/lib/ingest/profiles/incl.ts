import type ExcelJS from "exceljs";
import { parseCycleHeader, parseDateCell } from "./dates";
import { cellNumber, cellText, type ImportIssue, type ParsedCycle, type ParsedInstrument, type ParsedThreshold } from "./position";

/** Sheet 2: INC summary table. No raw profile; numbers are pasted from the probe software. */
export interface IncReading {
  instrumentCode: string;
  plate: string;
  cycleIndex: number;
  instrumentCycleNo?: number;
  dispABaseMm?: number; depthABaseM?: number;
  dispBBaseMm?: number; depthBBaseM?: number;
  dispAPrevMm?: number; depthAPrevM?: number;
  dispBPrevMm?: number; depthBPrevM?: number;
  status: "ok" | "invalid";
  rawText?: string;
  sourceRef: string;
}

export interface IncParseResult {
  profile: "incl_summary";
  sheet: string;
  typeCode: "inclinometer";
  cycles: ParsedCycle[];
  instruments: ParsedInstrument[];
  thresholds: ParsedThreshold[];
  readings: IncReading[];
  issues: ImportIssue[];
  rowsTotal: number; rowsOk: number; rowsError: number;
}

export function parseIncSummary(ws: ExcelJS.Worksheet): IncParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const thresholds: ParsedThreshold[] = [];
  const readings: IncReading[] = [];
  const lastByInstrument = new Map<string, IncReading>();

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const a = cellText(row.getCell(1));
    if (/Cảnh báo lần 1/i.test(cellText(row.getCell(2)))) {
      const labels = [2, 3, 4].map((k) => cellText(row.getCell(k)));
      const next = ws.getRow(r + 1);
      thresholds.push({
        quantity: "max_disp_abs", unit: "mm",
        level1: cellNumber(next.getCell(2)), level2: cellNumber(next.getCell(3)), level3: cellNumber(next.getCell(4)),
        source: labels.join(" | "), sourceRow: r + 2,
      });
    }
    if (/INC-\d+/i.test(a) && !instruments.some((i) => i.code === a)) {
      instruments.push({ code: a, locationDesc: cellText(row.getCell(2)), crs: "n/a", sourceRef: `${sheet}!A${r}` });
    }

    const header = parseCycleHeader(a);
    if (header && !/INC-\d+/i.test(a)) {
      const surveyedAt = parseDateCell(row.getCell(2)) ?? header.surveyedAt;
      let cycle = cycles.find((c) => c.cycleNo === header.cycleNo && c.surveyedAt === surveyedAt);
      if (!cycle && surveyedAt) {
        cycle = { index: cycles.length, cycleNo: header.cycleNo, label: `CK${header.cycleNo}`, surveyedAt, sourceRow: r };
        cycles.push(cycle);
      }
      continue;
    }
    if (!/INC-\d+/i.test(a) || !cycles.length) continue;
    const cycle = cycles[cycles.length - 1];
    const num = (col: number): number | undefined => {
      const cell = row.getCell(col);
      const v = cell.value;
      if (v instanceof Date || (v && typeof v === "object" && "result" in v && (v as { result: unknown }).result instanceof Date)) {
        dateCorrupted = true;
        issues.push({
          sheet, row: r, column: String(col), severity: "error", code: "DATE_IN_NUMBER_CELL",
          message: `Ô số bị Excel đổi thành ngày (${cellText(cell) || String(v)})`,
        });
        return undefined;
      }
      return cellNumber(cell);
    };
    let dateCorrupted = false;
    const ownCycleText = cellText(row.getCell(3));
    const ownCycle = ownCycleText.match(/(\d+)/);
    const reading: IncReading = {
      instrumentCode: a, plate: cellText(row.getCell(2)), cycleIndex: cycle.index,
      instrumentCycleNo: ownCycle ? Number(ownCycle[1]) : undefined,
      dispABaseMm: num(4), depthABaseM: num(5), dispBBaseMm: num(6), depthBBaseM: num(7),
      dispAPrevMm: num(8), depthAPrevM: num(9), dispBPrevMm: num(10), depthBPrevM: num(11),
      status: "ok", sourceRef: `${sheet}!A${r}`,
    };
    const allValues = [reading.dispABaseMm, reading.dispBBaseMm, reading.dispAPrevMm, reading.dispBPrevMm];
    if (dateCorrupted || allValues.every((v) => v === undefined)) {
      reading.status = "invalid";
      reading.rawText = cellText(row.getCell(4)) || String(row.getCell(4).value ?? "");
    }
    const prev = lastByInstrument.get(a);
    if (prev && prev.dispABaseMm === reading.dispABaseMm && prev.dispBBaseMm === reading.dispBBaseMm) {
      issues.push({ sheet, row: r, column: "D", severity: "warning", code: "REPEATED_VALUES", message: `${a} lặp số của chu kỳ trước` });
    }
    if (reading.status === "ok") lastByInstrument.set(a, reading);
    readings.push(reading);
  }
  return {
    profile: "incl_summary", sheet, typeCode: "inclinometer", cycles, instruments, thresholds, readings, issues,
    rowsTotal: readings.length, rowsOk: readings.filter((r) => r.status === "ok").length,
    rowsError: readings.filter((r) => r.status !== "ok").length,
  };
}
