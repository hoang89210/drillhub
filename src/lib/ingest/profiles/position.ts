import type ExcelJS from "exceljs";

/**
 * Shared profile for sheets 1 / 3 / 11 (position tables): raw X/Y/Z are columns B/C/D;
 * columns E–J and M are Excel formulas whose CACHED values are read only for cross-checking.
 * Never map a sheet 1:1 to a DB table — this parser outputs cycles, instruments, raw
 * measurements, control points, thresholds, notes and issues.
 */

export type MeasureStatus = "ok" | "not_measured" | "obstructed" | "invalid";
export type Severity = "error" | "warning";

export interface ImportIssue {
  sheet: string;
  row: number;
  column: string;
  severity: Severity;
  code: string;
  message: string;
}

export interface ParsedCycle {
  index: number;
  cycleNo: number;
  label: string;
  surveyedAt: string; // ISO date yyyy-mm-dd
  sourceRow: number;
}

export interface ParsedControlPoint {
  code: string;
  xM: number;
  yM: number;
  zM: number;
  crs: string;
  sourceRef: string;
}

export interface ParsedThreshold {
  quantity: string;
  unit: string;
  level1?: number;
  level2?: number;
  level3?: number;
  source: string;
  sourceRow: number;
}

export interface ParsedInstrument {
  code: string;
  groupCode?: string;
  locationDesc?: string;
  xM?: number;
  yM?: number;
  zM?: number;
  pipeTopElevationM?: number;
  siteDatumOffsetM?: number;
  heightM?: number;
  crs: string;
  sourceRef: string;
}

export interface ParsedPositionReading {
  instrumentCode: string;
  cycleIndex: number;
  xM?: number;
  yM?: number;
  zM?: number;
  status: MeasureStatus;
  rawText?: string;
  note?: string;
  sourceRef: string;
  cached: {
    dxBaseM?: number; dyBaseM?: number; dzBaseM?: number;
    dxPrevM?: number; dyPrevM?: number; dzPrevM?: number;
    vectorM?: number;
  };
}

export interface PositionParseResult {
  profile: "position";
  sheet: string;
  typeCode: string;
  crs: string;
  cycles: ParsedCycle[];
  controlPoints: ParsedControlPoint[];
  thresholds: ParsedThreshold[];
  instruments: ParsedInstrument[];
  readings: ParsedPositionReading[];
  issues: ImportIssue[];
  rowsTotal: number;
  rowsOk: number;
  rowsError: number;
}

export interface PositionProfileOptions {
  typeCode: string;
  crs?: string;
  /** Coordinates are in a local grid for the strut sheet. */
  localGrid?: boolean;
  /** Flag a coordinate jump larger than this (metres) as a warning. */
  jumpWarningM?: number;
}

const CYCLE_RE = /Chu\s*kỳ\s*(\d+)\s*-\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/i;
const CONTROL_RE = /^(D\d+|G\d+|MC\d+)$/i;
const NOTE_KIND: Array<[RegExp, MeasureStatus]> = [
  [/vướng/i, "obstructed"],
  [/không tiếp cận|không tiếp xúc/i, "not_measured"],
  [/mất mốc/i, "not_measured"],
  [/hỏng/i, "invalid"],
];

const pad = (n: number) => String(n).padStart(2, "0");

export function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (typeof v === "string") return v.trim();
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === "object" && "text" in v) return String((v as { text: unknown }).text).trim();
  return "";
}

/** Formula cells expose their cached value in `result` (exceljs). */
export function cellNumber(cell: ExcelJS.Cell): number | undefined {
  const v = cell.value;
  let n: unknown;
  if (v && typeof v === "object" && "result" in v) n = (v as { result: unknown }).result;
  else if (v instanceof Date) return undefined;
  else n = v;
  if (typeof n === "number" && Number.isFinite(n)) return n;
  if (typeof n === "string" && n.trim() !== "" && n.trim() !== "-") {
    const parsed = Number(n.replace(",", "."));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function isoDate(day: number, month: number, year: number): string | undefined {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function noteStatus(text: string): { status: MeasureStatus; note?: string } {
  for (const [re, status] of NOTE_KIND) if (re.test(text)) return { status, note: text };
  return { status: "ok", note: text || undefined };
}

function groupCodeOf(code: string): string | undefined {
  const i = code.lastIndexOf("-");
  return i > 0 ? code.slice(0, i) : undefined;
}

export function parsePositionSheet(
  ws: ExcelJS.Worksheet,
  options: PositionProfileOptions,
): PositionParseResult {
  const sheet = ws.name;
  const crs = options.crs ?? "VN-2000";
  const issues: ImportIssue[] = [];
  const cycles: ParsedCycle[] = [];
  const controlPoints: ParsedControlPoint[] = [];
  const thresholds: ParsedThreshold[] = [];
  const instruments: ParsedInstrument[] = [];
  const readings: ParsedPositionReading[] = [];
  const firstReadingByInstrument = new Map<string, { x?: number; y?: number; z?: number }>();
  const lastReadingByInstrument = new Map<string, { x?: number; y?: number; z?: number }>();

  const addIssue = (row: number, column: string, code: string, message: string, severity: Severity = "warning") =>
    issues.push({ sheet, row, column, code, message, severity });

  // Header area: control points (TÊN MỐC) and static threshold table.
  let inControlBlock = false;
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const a = cellText(row.getCell(1));
    if (CYCLE_RE.test(a)) break; // data table starts
    if (/TÊN MỐC/i.test(a)) inControlBlock = true;
    if (/Cảnh báo|Giá trị dừng|Giá trị hành động/i.test(cellText(row.getCell(2)))) {
      const headerLabels = [2, 3, 4].map((k) => cellText(row.getCell(k)));
      const next = ws.getRow(r + 1);
      const headerThreshold = headerLabels.join(" | ");
      const unit = /\(cm\)/i.test(headerThreshold) ? "cm" : "mm";
      const factor = unit === "cm" ? 10 : 1;
      const parsed: { level1?: number; level2?: number; level3?: number } = {};
      headerLabels.forEach((label, idx) => {
        const raw = cellNumber(next.getCell(idx + 2));
        if (raw === undefined) return;
        const value = raw * factor;
        if (/lần 2/i.test(label)) parsed.level2 ??= value;
        else if (/dừng|hành động/i.test(label)) parsed.level3 ??= value;
        else if (/cảnh báo/i.test(label)) parsed.level1 ??= value;
      });
      thresholds.push({
        quantity: "vector_xy", unit: "mm",
        level1: parsed.level1, level2: parsed.level2, level3: parsed.level3,
        source: headerThreshold, sourceRow: r + 2,
      });
      inControlBlock = false;
      continue;
    }
    if (inControlBlock && CONTROL_RE.test(a)) {
      const x = cellNumber(row.getCell(2));
      const y = cellNumber(row.getCell(3));
      const z = cellNumber(row.getCell(4));
      if (x !== undefined && y !== undefined && z !== undefined) {
        controlPoints.push({ code: a, xM: x, yM: y, zM: z, crs, sourceRef: `${sheet}!A${r}` });
      }
    }
  }

  // Data blocks: a cycle header row, then its point rows until the next header.
  let current: ParsedCycle | undefined;
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const match = cellText(row.getCell(1)).match(CYCLE_RE);
    if (match) {
      const surveyedAt = isoDate(Number(match[2]), Number(match[3]), Number(match[4]));
      const cycleNo = Number(match[1]);
      if (!surveyedAt) addIssue(r, "A", "BAD_CYCLE_DATE", "Không đọc được ngày chu kỳ", "error");
      let cycle = surveyedAt ? cycles.find((c) => c.cycleNo === cycleNo && c.surveyedAt === surveyedAt) : undefined;
      if (!cycle && surveyedAt) {
        cycle = {
          index: cycles.length, cycleNo, label: `CK${cycleNo}`,
          surveyedAt, sourceRow: r,
        };
        cycles.push(cycle);
      }
      current = cycle;
      continue;
    }
    if (!current) continue;
    const code = cellText(row.getCell(1));
    if (!code) continue;
    if (/Vị trí quan trắc|Tọa độ|Độ lệch|Ghi chú|STT/i.test(code)) continue;

    const x = cellNumber(row.getCell(2));
    const y = cellNumber(row.getCell(3));
    const z = cellNumber(row.getCell(4));
    const noteText = [cellText(row.getCell(11)), cellText(row.getCell(12))].filter(Boolean).join("; ");
    const { status, note } = noteStatus(noteText);
    const sourceRef = `${sheet}!A${r}`;

    if (!instruments.some((i) => i.code === code)) {
      instruments.push({
        code, groupCode: groupCodeOf(code), xM: x, yM: y, zM: z,
        crs, sourceRef,
      });
    }

    if (status !== "ok" || (x === undefined && y === undefined && z === undefined)) {
      readings.push({
        instrumentCode: code, cycleIndex: current.index, xM: x, yM: y, zM: z,
        status: status === "ok" ? "not_measured" : status, rawText: noteText || undefined,
        note, sourceRef, cached: {},
      });
      addIssue(r, "B", "NO_RAW_VALUE", `Điểm ${code} không có số đo (${noteText || "trống"})`,
        status === "invalid" ? "error" : "warning");
      continue;
    }

    // Data-quality checks: exact repeats and implausible coordinate jumps.
    const prev = lastReadingByInstrument.get(code);
    if (prev && prev.x === x && prev.y === y && prev.z === z) {
      addIssue(r, "B", "REPEATED_VALUES", `Số đo ${code} giống hệt kỳ trước`);
    }
    const jump = options.jumpWarningM ?? 1;
    if (prev && ((prev.x !== undefined && x !== undefined && Math.abs(x - prev.x) > jump) ||
      (prev.y !== undefined && y !== undefined && Math.abs(y - prev.y) > jump))) {
      addIssue(r, "B", "COORD_JUMP", `Tọa độ ${code} nhảy > ${jump} m so với kỳ trước`);
    }
    if (!firstReadingByInstrument.has(code)) firstReadingByInstrument.set(code, { x, y, z });
    lastReadingByInstrument.set(code, { x, y, z });

    readings.push({
      instrumentCode: code, cycleIndex: current.index, xM: x, yM: y, zM: z,
      status, note, sourceRef,
      cached: {
        dxBaseM: cellNumber(row.getCell(5)), dyBaseM: cellNumber(row.getCell(6)), dzBaseM: cellNumber(row.getCell(7)),
        dxPrevM: cellNumber(row.getCell(8)), dyPrevM: cellNumber(row.getCell(9)), dzPrevM: cellNumber(row.getCell(10)),
        vectorM: cellNumber(row.getCell(13)),
      },
    });
  }

  const rowsOk = readings.filter((r) => r.status === "ok").length;
  return {
    profile: "position", sheet, typeCode: options.typeCode, crs,
    cycles, controlPoints, thresholds, instruments, readings, issues,
    rowsTotal: readings.length, rowsOk, rowsError: readings.length - rowsOk,
  };
}
