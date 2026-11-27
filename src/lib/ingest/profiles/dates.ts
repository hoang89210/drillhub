import type ExcelJS from "exceljs";
import { isoDate } from "./position";

/** The customer's sheets use dd/mm/yyyy, dd-mm-yyyy, plain Date cells and 'Chu kỳ N - date'. */
export function parseDateCell(cell: ExcelJS.Cell): string | undefined {
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v && typeof v === "object" && "result" in v) {
    const r = (v as { result: unknown }).result;
    if (r instanceof Date) return r.toISOString().slice(0, 10);
  }
  const text = typeof v === "string" ? v : "";
  const m = text.match(/(\d{1,2})\s*[\/\-]\s*(\d{1,2})\s*[\/\-]\s*(\d{4})/);
  return m ? isoDate(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
}

export function parseCycleHeader(text: string): { cycleNo: number; surveyedAt?: string } | undefined {
  const m = text.match(/chu\s*kỳ\s*(\d+)/i);
  if (!m) return undefined;
  return { cycleNo: Number(m[1]), surveyedAt: parseDateFromText(text) };
}

export function parseDateFromText(text: string): string | undefined {
  const m = text.match(/(\d{1,2})\s*[\/\-]\s*(\d{1,2})\s*[\/\-]\s*(\d{4})/);
  return m ? isoDate(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
}
