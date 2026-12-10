/** Inclinometer probe file (.acf). Checksum mismatch warns; it never drops the row. */

export interface AcfReading {
  depthM: number;
  a0: number;
  a180: number;
  b0: number;
  b180: number;
  checksumA?: number;
  checksumB?: number;
  checksumAOk: boolean;
  checksumBOk: boolean;
}

export interface AcfFile {
  hole: string;
  surveyedAt?: string;
  readings: AcfReading[];
  warnings: string[];
}

const TOLERANCE = 0.05;

function num(v: string | undefined): number | undefined {
  if (v === undefined || v.trim() === "") return undefined;
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : undefined;
}

function dateOf(raw: string): string | undefined {
  const m = raw.match(/(\d{4}-\d{2}-\d{2})/);
  return m?.[1];
}

/** Parse one probe export. Blank lines and the column header are skipped. */
export function parseAcf(text: string): AcfFile {
  const warnings: string[] = [];
  let hole = "";
  let surveyedAt: string | undefined;
  const readings: AcfReading[] = [];
  let header: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^depth\s*,/i.test(trimmed)) {
      if (/^depth\s*,/i.test(trimmed)) header = trimmed.split(",").map((p) => p.trim().toLowerCase());
      continue;
    }
    const holeMatch = trimmed.match(/^Site\s*\/\s*Hole\s*=\s*([^,]+)/i);
    if (holeMatch) {
      hole = holeMatch[1].trim();
      continue;
    }
    const when = trimmed.match(/^(?:Initial Date\/Time|Data\d+)\s*=\s*([^,]+)/i);
    if (when) {
      surveyedAt = surveyedAt ?? dateOf(when[1]);
      continue;
    }
    if (!/^-?\d/.test(trimmed)) continue;
    const cells = trimmed.split(",").map((p) => num(p));
    const at = (name: string, fallback: number) => {
      const idx = header.findIndex((h) => h.replace(/\s+/g, "") === name);
      return cells[idx >= 0 ? idx : fallback];
    };
    // B180 is the last reading column, never the trailing checksum.
    const depth = at("depth", 0);
    const a0 = at("a0", 1);
    const a180 = at("a180", 2);
    const b0 = at("b0", 3);
    const b180 = at("b180", 4);
    const sumA = cells[5];
    const sumB = cells[6];
    if (depth === undefined || a0 === undefined || a180 === undefined || b0 === undefined || b180 === undefined) {
      warnings.push(`Bỏ qua dòng không đủ số: ${trimmed.slice(0, 80)}`);
      continue;
    }
    const checksumAOk = sumA === undefined || Math.abs(a0 + a180 - sumA) <= TOLERANCE;
    const checksumBOk = sumB === undefined || Math.abs(b0 + b180 - sumB) <= TOLERANCE;
    if (!checksumAOk) warnings.push(`Độ sâu ${depth}: checksum A lệch (A0+A180=${a0 + a180}, file=${sumA}).`);
    if (!checksumBOk) warnings.push(`Độ sâu ${depth}: checksum B lệch (B0+B180=${b0 + b180}, file=${sumB}).`);
    readings.push({
      depthM: depth, a0, a180, b0, b180,
      ...(sumA !== undefined ? { checksumA: sumA } : {}),
      ...(sumB !== undefined ? { checksumB: sumB } : {}),
      checksumAOk, checksumBOk,
    });
  }
  if (!hole) warnings.push("File không có Site / Hole.");
  if (readings.length === 0) warnings.push("File không có dòng số đọc.");
  return { hole, ...(surveyedAt ? { surveyedAt } : {}), readings, warnings };
}
