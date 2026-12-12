/**
 * Darkened inclinometer block from the date sheets (Depth → B-Aver.).
 * Probe constant 80 is the workbook factor ROUND(reading / 2 * 80, 0) and / 80 on increments.
 * Callers must show it; it is not a hidden guess.
 */
export const DEFAULT_PROBE_FACTOR = 80;

export type FormulaKey = "elevation" | "incA" | "cumA" | "incB" | "cumB" | "sumA" | "sumB" | "avgA" | "avgB";
export type RawKey = "depth" | "a0" | "a180" | "b0" | "b180";

export interface InclSheetRow {
  depth: number;
  elevation: number | null;
  a0: number | null;
  a180: number | null;
  b0: number | null;
  b180: number | null;
  incA: number | null;
  cumA: number | null;
  incB: number | null;
  cumB: number | null;
  sumA: number | null;
  sumB: number | null;
  locks: Partial<Record<Exclude<FormulaKey, "avgA" | "avgB">, number>>;
}

export interface BaselineDiff { depth: number; diffA: number; diffB: number }

export interface InclSheetContext {
  factor: number;
  pipeTopM?: number;
  /** Earliest cycle of this point. Empty means this entry is the baseline: increments stay 0. */
  baseline: BaselineDiff[];
  avgLocks?: Partial<Record<"avgA" | "avgB", number>>;
}

const depthKey = (d: number) => Math.round(d * 1000);

/** Workbook: ROUND(số đọc / 2 * 80, 0). */
export function readingToSheet(raw: number, factor = DEFAULT_PROBE_FACTOR): number {
  return Math.round(raw / 2 * factor);
}

/** First .acf column is depth, already stepping by 0.5. Do not flip the sign. */
export function sheetDepth(acfDepth: number): number {
  return acfDepth;
}

export function emptyRow(depth: number): InclSheetRow {
  return {
    depth, elevation: null, a0: null, a180: null, b0: null, b180: null,
    incA: null, cumA: null, incB: null, cumB: null, sumA: null, sumB: null, locks: {},
  };
}

export function rowsFromProbe(
  readings: Array<{ depthM: number; a0: number; a180: number; b0: number; b180: number }>,
  factor = DEFAULT_PROBE_FACTOR,
): InclSheetRow[] {
  return readings.map((r) => {
    const depth = sheetDepth(r.depthM);
    return {
      ...emptyRow(depth),
      elevation: depth,
      a0: readingToSheet(r.a0, factor),
      a180: readingToSheet(r.a180, factor),
      b0: readingToSheet(r.b0, factor),
      b180: readingToSheet(r.b180, factor),
    };
  });
}

function finite(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Shallow (smallest absolute depth) first, matching the sheet. */
export function displayOrder(rows: InclSheetRow[]): InclSheetRow[] {
  return [...rows].sort((a, b) => Math.abs(a.depth) - Math.abs(b.depth) || a.depth - b.depth);
}

export function recompute(rows: InclSheetRow[], ctx: InclSheetContext): { rows: InclSheetRow[]; avgA: number | null; avgB: number | null } {
  const factor = ctx.factor;
  const base = new Map(ctx.baseline.map((b) => [depthKey(b.depth), b]));
  const hasBaseline = ctx.baseline.length > 0;
  const prepared = rows.map((row) => {
    const diffA = finite(row.a0) && finite(row.a180) ? row.a0 - row.a180 : null;
    const diffB = finite(row.b0) && finite(row.b180) ? row.b0 - row.b180 : null;
    const prev = base.get(depthKey(row.depth))
      ?? base.get(depthKey(Math.abs(row.depth)))
      ?? base.get(depthKey(-Math.abs(row.depth)));
    const incA = row.locks.incA ?? (hasBaseline && diffA !== null && prev ? (diffA - prev.diffA) / factor : 0);
    const incB = row.locks.incB ?? (hasBaseline && diffB !== null && prev ? (diffB - prev.diffB) / factor : 0);
    const sumA = row.locks.sumA ?? (finite(row.a0) && finite(row.a180) ? row.a0 + row.a180 : null);
    const sumB = row.locks.sumB ?? (finite(row.b0) && finite(row.b180) ? row.b0 + row.b180 : null);
    const elevation = row.locks.elevation ?? row.depth;
    return { ...row, incA, incB, sumA, sumB, elevation };
  });

  const deepestFirst = prepared
    .map((row, index) => ({ row, index }))
    .sort((a, b) => Math.abs(b.row.depth) - Math.abs(a.row.depth));
  let deeperCumA = 0;
  let deeperCumB = 0;
  const cumA = new Map<number, number>();
  const cumB = new Map<number, number>();
  for (const { row, index } of deepestFirst) {
    const nextA = row.locks.cumA ?? (row.incA ?? 0) + deeperCumA;
    const nextB = row.locks.cumB ?? (row.incB ?? 0) + deeperCumB;
    cumA.set(index, nextA);
    cumB.set(index, nextB);
    deeperCumA = nextA;
    deeperCumB = nextB;
  }
  const withCum = prepared.map((row, index) => ({
    ...row,
    cumA: cumA.get(index) ?? null,
    cumB: cumB.get(index) ?? null,
  }));
  const sumsA = withCum.map((r) => r.sumA).filter(finite);
  const sumsB = withCum.map((r) => r.sumB).filter(finite);
  const avgA = ctx.avgLocks?.avgA ?? (sumsA.length ? sumsA.reduce((a, b) => a + b, 0) / sumsA.length : null);
  const avgB = ctx.avgLocks?.avgB ?? (sumsB.length ? sumsB.reduce((a, b) => a + b, 0) / sumsB.length : null);
  return { rows: displayOrder(withCum), avgA, avgB };
}

export interface ReportRawReading {
  depth: number;
  elevation?: number | null;
  a0: number | null;
  a180: number | null;
  b0: number | null;
  b180: number | null;
}

export interface ReportRawRow {
  depth: number;
  elevation: number | null;
  a0: number | null;
  a180: number | null;
  b0: number | null;
  b180: number | null;
  incA: number | null;
  cumA: number | null;
  prevA: number | null;
  incB: number | null;
  cumB: number | null;
  prevB: number | null;
}

function pair(row: ReportRawReading): { a: number | null; b: number | null } {
  return {
    a: finite(row.a0) && finite(row.a180) ? row.a0 - row.a180 : null,
    b: finite(row.b0) && finite(row.b180) ? row.b0 - row.b180 : null,
  };
}

/** Increments and cumulative displacement versus an explicit baseline date. */
export function buildReportRaw(input: {
  view: ReportRawReading[];
  /** One row per depth: hướng A = A0-A180, hướng B = B0-B180 of kỳ đầu. */
  baseline: BaselineDiff[];
  previous: ReportRawReading[] | null;
  sameAsBaseline: boolean;
  factor: number;
}): ReportRawRow[] {
  const base = new Map(input.baseline.map((r) => [depthKey(r.depth), { a: r.diffA, b: r.diffB }]));
  const cumulate = (rows: ReportRawReading[], zero: boolean) => {
    const ordered = [...rows].sort((a, b) => Math.abs(b.depth) - Math.abs(a.depth));
    let runA = 0;
    let runB = 0;
    const out = new Map<number, { incA: number | null; cumA: number | null; incB: number | null; cumB: number | null }>();
    for (const row of ordered) {
      const key = depthKey(row.depth);
      if (zero) {
        out.set(key, { incA: 0, cumA: 0, incB: 0, cumB: 0 });
        continue;
      }
      const own = pair(row);
      const origin = base.get(key) ?? base.get(depthKey(Math.abs(row.depth))) ?? base.get(depthKey(-Math.abs(row.depth)));
      const incA = own.a === null || !origin ? null : (own.a - origin.a) / input.factor;
      const incB = own.b === null || !origin ? null : (own.b - origin.b) / input.factor;
      if (incA !== null) runA += incA;
      if (incB !== null) runB += incB;
      out.set(key, {
        incA, incB,
        cumA: incA === null ? null : runA,
        cumB: incB === null ? null : runB,
      });
    }
    return out;
  };
  const viewCum = cumulate(input.view, input.sameAsBaseline);
  const prevCum = input.previous ? cumulate(input.previous, false) : null;
  return [...input.view]
    .sort((a, b) => Math.abs(a.depth) - Math.abs(b.depth) || a.depth - b.depth)
    .map((row) => {
      const key = depthKey(row.depth);
      const cur = viewCum.get(key) ?? { incA: null, cumA: null, incB: null, cumB: null };
      const prev = prevCum?.get(key);
      return {
        depth: row.depth,
        elevation: row.elevation ?? null,
        a0: row.a0, a180: row.a180, b0: row.b0, b180: row.b180,
        incA: cur.incA, cumA: cur.cumA, incB: cur.incB, cumB: cur.cumB,
        prevA: prev && cur.cumA !== null && prev.cumA !== null ? cur.cumA - prev.cumA : null,
        prevB: prev && cur.cumB !== null && prev.cumB !== null ? cur.cumB - prev.cumB : null,
      };
    });
}

export function editRaw(rows: InclSheetRow[], index: number, key: RawKey, value: number | null, ctx: InclSheetContext): { rows: InclSheetRow[]; avgA: number | null; avgB: number | null } {
  const next = rows.map((row, i) => {
    if (i !== index) return row;
    const locks = { ...row.locks };
    delete locks.elevation;
    delete locks.incA;
    delete locks.incB;
    delete locks.cumA;
    delete locks.cumB;
    delete locks.sumA;
    delete locks.sumB;
    return { ...row, [key]: value ?? (key === "depth" ? row.depth : null), locks };
  });
  return recompute(next, { ...ctx, avgLocks: {} });
}

export function editFormula(
  rows: InclSheetRow[],
  index: number,
  key: Exclude<FormulaKey, "avgA" | "avgB">,
  value: number | null,
  ctx: InclSheetContext,
): { rows: InclSheetRow[]; avgA: number | null; avgB: number | null } {
  const next = rows.map((row, i) => {
    if (i !== index) return row;
    const locks = { ...row.locks };
    if (value === null) delete locks[key];
    else locks[key] = value;
    return { ...row, locks };
  });
  return recompute(next, ctx);
}
