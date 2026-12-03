/** Caps for the import plan. A full workbook used to emit ~29k single-row inserts and timed out on Vercel. */
export const IMPORT_CHUNK = 4000;
export const IMPORT_STATEMENT_BUDGET = 80;

export class ImportPlanError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ImportPlanError";
    this.code = code;
  }
}

export function chunk<T>(rows: T[], size = IMPORT_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** Last row wins, so one INSERT ... ON CONFLICT never touches the same key twice. */
export function lastBy<T>(rows: T[], key: (row: T) => string): T[] {
  const map = new Map<string, T>();
  for (const row of rows) map.set(key(row), row);
  return [...map.values()];
}
