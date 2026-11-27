import type ExcelJS from "exceljs";
import { parseCycleHeader, parseDateCell } from "./dates";
import { cellNumber, cellText, type ImportIssue, type ParsedCycle, type ParsedInstrument, type ParsedThreshold } from "./position";

export interface TiltReading {
  instrumentCode: string;
  cycleIndex: number;
  direction: "X" | "Y";
  dUpperMm?: number;
  dLowerMm?: number;
  hUpper?: number;
  hLower?: number;
  status: "ok" | "invalid";
  cached?: { fMm?: number; eps?: number; dEps?: number; limit?: number };
  rawText?: string;
  sourceRef: string;
}

export interface TiltParseResult {
  profile: "tilt_pair";
  sheet: string;
  typeCode: "crane_tilt" | "kingpost_tilt";
  heightUnit: "m" | "mm";
  cycles: ParsedCycle[];
  instruments: ParsedInstrument[];
  thresholds: ParsedThreshold[];
  readings: TiltReading[];
  issues: ImportIssue[];
  rowsTotal: number; rowsOk: number; rowsError: number;
}

const ratio = (text: string): number | undefined => {
  const m = text.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
  if (m) return Number(m[1]) / Number(m[2]);
  const percent = text.match(/^\s*(\d+(?:[.,]\d+)?)\s*%/);
  if (percent) return Number(percent[1].replace(",", ".")) / 100;
  return undefined;
};

function thresholdFrom(ws: ExcelJS.Worksheet, sheet: string, mode: "percent_h" | "ratio"): ParsedThreshold[] {
  const out: ParsedThreshold[] = [];
  for (let r = 1; r <= Math.min(ws.rowCount, 40); r++) {
    const row = ws.getRow(r);
    if (!/Cảnh báo|Giá trị dừng/i.test(cellText(row.getCell(2)))) continue;
    const next = ws.getRow(r + 1);
    const labels = [2, 3, 4, 5].map((k) => cellText(row.getCell(k)));
    const values = [2, 3, 4, 5].map((k) => cellText(next.getCell(k)));
    const entries = values.map((raw, i) => ({ label: labels[i], raw, value: ratio(raw) }));
    const parsed = entries.filter((e): e is { label: string; raw: string; value: number } => e.value !== undefined);
    out.push({
      quantity: "eps", unit: mode === "ratio" ? "ratio" : "%H",
      level1: parsed[0]?.value,
      level3: entries.find((e) => /dừng/i.test(e.label))?.value ??
        (parsed.length > 1 ? parsed[parsed.length - 1].value : undefined),
      source: `${labels.join(" | ")} => ${values.join(" | ")}`, sourceRow: r + 2,
    });
    break;
  }
  return out;
}

/** Sheet 4 — crane tilt: each crane/direction is a pair of rows (point 1 lower, 2 upper). */
export function parseCraneTilt(ws: ExcelJS.Worksheet): TiltParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const readings: TiltReading[] = [];
  const last = new Map<string, TiltReading>();

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const text = cellText(row.getCell(1));
    const header = parseCycleHeader(text);
    if (header) {
      const surveyedAt = parseDateCell(row.getCell(2)) ?? header.surveyedAt;
      if (surveyedAt && !cycles.some((c) => c.cycleNo === header.cycleNo && c.surveyedAt === surveyedAt)) {
        cycles.push({ index: cycles.length, cycleNo: header.cycleNo, label: `CK${header.cycleNo}`, surveyedAt, sourceRow: r });
      }
      continue;
    }
    if (!cycles.length) continue;
    const point = cellText(row.getCell(1));
    if (!/^[A-Z]{2}\d+-\d+$/.test(point)) continue; // CT1-1..CT4-4
    const direction = cellText(row.getCell(13));
    if (direction !== "X" && direction !== "Y") continue;
    const instrumentCode = point.replace(/-\d+$/, "");
    if (!instruments.some((i) => i.code === instrumentCode && i.locationDesc === direction)) {
      instruments.push({ code: instrumentCode, groupCode: instrumentCode, locationDesc: direction, crs: "n/a", sourceRef: `${sheet}!A${r}` });
    }
    const upper = cellNumber(row.getCell(2)) === 2; // column B: 1 = lower, 2 = upper
    const key = `${cycles.length - 1}|${instrumentCode}|${direction}`;
    let reading = last.get(key);
    if (!reading) {
      reading = {
        instrumentCode, cycleIndex: cycles.length - 1, direction,
        status: "ok", sourceRef: `${sheet}!A${r}`, cached: {},
      };
      last.set(key, reading);
      readings.push(reading);
    }
    const distance = cellNumber(row.getCell(3));
    const height = cellNumber(row.getCell(7));
    if (upper) { reading.dUpperMm = distance; reading.hUpper = height; }
    else { reading.dLowerMm = distance; reading.hLower = height; }
    reading.cached = {
      fMm: cellNumber(row.getCell(5)) ?? reading.cached?.fMm,
      eps: cellNumber(row.getCell(9)) ?? reading.cached?.eps,
      dEps: cellNumber(row.getCell(10)) ?? reading.cached?.dEps,
      limit: cellNumber(row.getCell(12)) ?? reading.cached?.limit,
    };
    if (reading.dUpperMm === undefined || reading.dLowerMm === undefined || reading.hUpper === undefined || reading.hLower === undefined) {
      reading.status = "invalid";
    }
  }
  return {
    profile: "tilt_pair", sheet, typeCode: "crane_tilt", heightUnit: "m",
    cycles, instruments, thresholds: thresholdFrom(ws, sheet, "percent_h"), readings, issues,
    rowsTotal: readings.length, rowsOk: readings.filter((r) => r.status === "ok").length,
    rowsError: readings.filter((r) => r.status !== "ok").length,
  };
}

/** Sheet 8 — kingpost tilt: heights are mm, ε is |f/Δh|, thresholds 1/150 and 1/100. */
export function parseKingpostTilt(ws: ExcelJS.Worksheet): TiltParseResult {
  const sheet = ws.name;
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const instruments: ParsedInstrument[] = [];
  const readings: TiltReading[] = [];
  const last = new Map<string, TiltReading>();

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const text = cellText(row.getCell(1));
    const header = parseCycleHeader(text);
    if (header) {
      const surveyedAt = header.surveyedAt ?? parseDateFromRow(row);
      if (surveyedAt && !cycles.some((c) => c.cycleNo === header.cycleNo && c.surveyedAt === surveyedAt)) {
        cycles.push({ index: cycles.length, cycleNo: header.cycleNo, label: `CK${header.cycleNo}`, surveyedAt, sourceRow: r });
      }
      continue;
    }
    if (!cycles.length) continue;
    const code = cellText(row.getCell(2));
    if (!/^K-\d+$/.test(code)) continue;
    const direction = cellText(row.getCell(3));
    if (direction !== "X" && direction !== "Y") continue;
    const subPoint = cellNumber(row.getCell(4));
    const instrumentCode = code;
    if (!instruments.some((i) => i.code === code && i.locationDesc === direction)) {
      instruments.push({ code, locationDesc: direction, crs: "n/a", sourceRef: `${sheet}!B${r}` });
    }
    const upper = subPoint !== undefined && subPoint % 1 !== 0; // 1.1 / 2.2 are upper points
    const key = `${cycles.length - 1}|${code}|${direction}`;
    let reading = last.get(key);
    if (!reading) {
      reading = {
        instrumentCode, cycleIndex: cycles.length - 1, direction,
        status: "ok", sourceRef: `${sheet}!B${r}`, cached: {},
      };
      last.set(key, reading);
      readings.push(reading);
    }
    const distance = cellNumber(row.getCell(5));
    const height = cellNumber(row.getCell(7));
    if (upper) { reading.dUpperMm = distance; reading.hUpper = height; }
    else { reading.dLowerMm = distance; reading.hLower = height; }
    reading.cached = {
      fMm: cellNumber(row.getCell(6)) ?? reading.cached?.fMm,
      eps: cellNumber(row.getCell(8)) ?? reading.cached?.eps,
      dEps: cellNumber(row.getCell(9)) ?? reading.cached?.dEps,
      limit: cellNumber(row.getCell(10)) ?? reading.cached?.limit,
    };
    if (reading.dUpperMm === undefined || reading.dLowerMm === undefined || reading.hUpper === undefined || reading.hLower === undefined) {
      reading.status = "invalid";
    }
  }
  return {
    profile: "tilt_pair", sheet, typeCode: "kingpost_tilt", heightUnit: "mm",
    cycles, instruments, thresholds: thresholdFrom(ws, sheet, "ratio"), readings, issues,
    rowsTotal: readings.length, rowsOk: readings.filter((r) => r.status === "ok").length,
    rowsError: readings.filter((r) => r.status !== "ok").length,
  };
}

function parseDateFromRow(row: ExcelJS.Row): string | undefined {
  for (let k = 1; k <= 13; k++) {
    const v = parseDateCell(row.getCell(k));
    if (v) return v;
  }
  return undefined;
}
