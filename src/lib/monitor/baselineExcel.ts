import type ExcelJS from "exceljs";

export interface BaselineDraft {
  depth: number;
  diffA: number | null;
  diffB: number | null;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

function textOf(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "object" && "richText" in value) return value.richText.map((p) => p.text).join("");
  if (typeof value === "object" && "text" in value && value.text) return String(value.text);
  if (typeof value === "object" && "result" in value && value.result != null) return String(value.result);
  return String(value);
}

function numOf(value: ExcelJS.CellValue): number | null {
  const raw = textOf(value).trim().replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

const COL = {
  depth: ["depth", "dosau", "dosaum"],
  a0: ["a0", "a_0"],
  a180: ["a180", "a_180"],
  b0: ["b0", "b_0"],
  b180: ["b180", "b_180"],
  diffA: ["huonga", "diffa", "a0a180"],
  diffB: ["huongb", "diffb", "b0b180"],
};

function colIndex(header: string[], names: string[]): number {
  return header.findIndex((h) => names.includes(h));
}

/** Read kỳ đầu from the first sheet: Depth + hướng A/B, or A0/A180/B0/B180. */
export function parseBaselineSheet(ws: ExcelJS.Worksheet): BaselineDraft[] {
  let headerRow = 0;
  let header: string[] = [];
  for (let r = 1; r <= Math.min(ws.rowCount, 20); r++) {
    const cells = (ws.getRow(r).values as ExcelJS.CellValue[]).slice(1).map((v) => norm(textOf(v)));
    if (colIndex(cells, COL.depth) >= 0 && (colIndex(cells, COL.a0) >= 0 || colIndex(cells, COL.diffA) >= 0)) {
      headerRow = r;
      header = cells;
      break;
    }
  }
  if (!headerRow) return [];
  const depthCol = colIndex(header, COL.depth);
  const a0 = colIndex(header, COL.a0);
  const a180 = colIndex(header, COL.a180);
  const b0 = colIndex(header, COL.b0);
  const b180 = colIndex(header, COL.b180);
  const diffA = colIndex(header, COL.diffA);
  const diffB = colIndex(header, COL.diffB);
  const rows: BaselineDraft[] = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const depth = numOf(row.getCell(depthCol + 1).value);
    if (depth === null) continue;
    const rawA0 = a0 >= 0 ? numOf(row.getCell(a0 + 1).value) : null;
    const rawA180 = a180 >= 0 ? numOf(row.getCell(a180 + 1).value) : null;
    const rawB0 = b0 >= 0 ? numOf(row.getCell(b0 + 1).value) : null;
    const rawB180 = b180 >= 0 ? numOf(row.getCell(b180 + 1).value) : null;
    const directA = diffA >= 0 ? numOf(row.getCell(diffA + 1).value) : null;
    const directB = diffB >= 0 ? numOf(row.getCell(diffB + 1).value) : null;
    rows.push({
      depth: Math.abs(depth),
      diffA: rawA0 !== null && rawA180 !== null ? rawA0 - rawA180 : directA,
      diffB: rawB0 !== null && rawB180 !== null ? rawB0 - rawB180 : directB,
    });
  }
  return rows;
}

/** Fill the kỳ đầu table. Match by absolute depth so 0.5 and -0.5 are the same row. */
export function mergeBaseline(existing: BaselineDraft[], incoming: BaselineDraft[]): BaselineDraft[] {
  if (existing.length === 0) return incoming;
  const byDepth = new Map(incoming.map((r) => [Math.round(Math.abs(r.depth) * 1000), r]));
  const used = new Set<number>();
  const merged = existing.map((row) => {
    const hit = byDepth.get(Math.round(Math.abs(row.depth) * 1000));
    if (!hit) return row;
    used.add(Math.round(Math.abs(hit.depth) * 1000));
    return { depth: row.depth, diffA: hit.diffA, diffB: hit.diffB };
  });
  for (const row of incoming) {
    const key = Math.round(Math.abs(row.depth) * 1000);
    if (!used.has(key)) merged.push(row);
  }
  return merged.sort((a, b) => a.depth - b.depth);
}
