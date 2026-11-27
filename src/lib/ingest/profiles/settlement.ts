import type ExcelJS from "exceljs";
import { parseCycleHeader, parseDateCell } from "./dates";
import { cellNumber, cellText, type ImportIssue, type ParsedControlPoint, type ParsedCycle, type ParsedInstrument, type ParsedThreshold } from "./position";

export interface SettlementReading {
  instrumentCode: string;
  cycleIndex: number;
  zM?: number;
  status: "ok" | "invalid";
  note?: string;
  cached: { dzPrevMm?: number; dzBaseMm?: number };
  sourceRef: string;
}

export interface SettlementCycleCache {
  cycleIndex: number;
  meanPrevMm?: number; meanBaseMm?: number; minPrevMm?: number; maxPrevMm?: number;
  minBaseMm?: number; maxBaseMm?: number; diffSettlement?: number;
  ratePrevMmMonth?: number; rateBaseMmMonth?: number;
  sourceRef: string;
}

export interface SettlementParseResult {
  profile: "settlement";
  sheet: string;
  typeCode: "settlement";
  cycles: ParsedCycle[];
  instruments: ParsedInstrument[];
  controlPoints: ParsedControlPoint[];
  thresholds: ParsedThreshold[];
  readings: SettlementReading[];
  cycleCache: SettlementCycleCache[];
  issues: ImportIssue[];
  rowsTotal: number; rowsOk: number; rowsError: number;
}

export function parseSettlement(ws: ExcelJS.Worksheet): SettlementParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const controlPoints: ParsedControlPoint[] = [];
  const thresholds: ParsedThreshold[] = [];
  const readings: SettlementReading[] = [];
  const cycleCache: SettlementCycleCache[] = [];
  const last = new Map<string, SettlementReading>();

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const a = cellText(row.getCell(1));
    const b = cellText(row.getCell(2));

    if (/Cảnh báo lần 1/i.test(b)) {
      const labels = [2, 3, 4].map((k) => cellText(row.getCell(k)));
      const next = ws.getRow(r + 1);
      const toMm = (col: number) => {
        const v = cellNumber(next.getCell(col));
        return v === undefined ? undefined : v * 10;
      };
      thresholds.push({
        quantity: "dz_base", unit: "mm",
        level1: toMm(2), level2: toMm(3), level3: toMm(4),
        source: labels.join(" | ") + " (cm → mm)", sourceRow: r + 2,
      });
    }
    if (/^MC\d+$/.test(b)) {
      const z = cellNumber(row.getCell(3));
      if (z !== undefined) controlPoints.push({ code: b, xM: 0, yM: 0, zM: z, crs: "national", sourceRef: `${sheet}!B${r}` });
    }

    const header = parseCycleHeader(a);
    if (header) {
      const surveyedAt = parseDateCell(row.getCell(2)) ?? header.surveyedAt;
      if (surveyedAt && !cycles.some((c) => c.cycleNo === header.cycleNo && c.surveyedAt === surveyedAt)) {
        const idx = cycles.length;
        cycles.push({ index: idx, cycleNo: header.cycleNo, label: `CK${header.cycleNo}`, surveyedAt, sourceRow: r });
        cycleCache.push({
          cycleIndex: idx,
          meanPrevMm: cellNumber(row.getCell(5)), meanBaseMm: cellNumber(row.getCell(6)),
          minPrevMm: cellNumber(row.getCell(7)), maxPrevMm: cellNumber(row.getCell(8)),
          minBaseMm: cellNumber(row.getCell(9)), maxBaseMm: cellNumber(row.getCell(10)),
          diffSettlement: cellNumber(row.getCell(11)),
          ratePrevMmMonth: cellNumber(row.getCell(12)), rateBaseMmMonth: cellNumber(row.getCell(13)),
          sourceRef: `${sheet}!A${r}`,
        });
      }
      continue;
    }
    if (!cycles.length || !/^M\d+$/.test(a)) continue;
    if (!instruments.some((i) => i.code === a)) instruments.push({ code: a, crs: "national", sourceRef: `${sheet}!A${r}` });
    const reading: SettlementReading = {
      instrumentCode: a, cycleIndex: cycles.length - 1, zM: cellNumber(row.getCell(2)),
      status: "ok", note: cellText(row.getCell(14)) || undefined,
      cached: { dzPrevMm: cellNumber(row.getCell(3)), dzBaseMm: cellNumber(row.getCell(4)) },
      sourceRef: `${sheet}!A${r}`,
    };
    if (reading.zM === undefined) reading.status = "invalid";
    const prev = last.get(a);
    if (prev && prev.zM === reading.zM) {
      issues.push({ sheet, row: r, column: "B", severity: "warning", code: "REPEATED_VALUES", message: `${a} cao độ giống hệt kỳ trước` });
    }
    if (reading.status === "ok") last.set(a, reading);
    readings.push(reading);
  }
  return {
    profile: "settlement", sheet, typeCode: "settlement", cycles, instruments, controlPoints, thresholds,
    readings, cycleCache, issues,
    rowsTotal: readings.length, rowsOk: readings.filter((r) => r.status === "ok").length,
    rowsError: readings.filter((r) => r.status !== "ok").length,
  };
}
