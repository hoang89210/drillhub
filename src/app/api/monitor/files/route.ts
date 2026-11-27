import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource } from "@/lib/data";
import { submitManualEntry, type ManualReading } from "@/lib/monitor/server";
import { MAX_UPLOAD_BYTES } from "@/lib/ingest/fileGuard";
import type { ManualEntryInput } from "@/lib/monitor/manualEntry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Minimal CSV: code,x,y,z[,note] — a total-station export transformed by the field team. */
function parseCsv(text: string): Array<{ code: string; x?: number; y?: number; z?: number; note?: string }> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: Array<{ code: string; x?: number; y?: number; z?: number; note?: string }> = [];
  for (const line of lines) {
    const cells = line.split(/[;,]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (/^(code|mã|stt|point)/i.test(cells[0] ?? "")) continue;
    const n = (v?: string) => v === undefined || v === "" ? undefined : Number(v.replace(",", "."));
    const code = cells[0] ?? "";
    if (!code) continue;
    out.push({ code, x: n(cells[1]), y: n(cells[2]), z: n(cells[3]), note: cells[4] || undefined });
  }
  return out;
}

export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "BAD_FORM", "Gửi multipart/form-data.");
  const file = form.get("file");
  const projectId = String(form.get("projectId") ?? "");
  const typeCode = String(form.get("typeCode") ?? "prism");
  const cycleNo = Number(form.get("cycleNo"));
  const surveyedAt = String(form.get("surveyedAt") ?? "");
  if (!(file instanceof File) || file.size > MAX_UPLOAD_BYTES) return jsonError(413, "FILE_TOO_LARGE", "File CSV tối đa 4 MB.");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !["prism", "crane_base", "strut", "settlement"].includes(typeCode) ||
    !Number.isInteger(cycleNo) || !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu projectId/loại đo/chu kỳ/ngày hợp lệ.");
  }
  const rows = parseCsv(await file.text());
  if (rows.length === 0) return jsonError(400, "NO_ROWS", "CSV không có dữ liệu.");
  if (rows.length > 1000) return jsonError(413, "TOO_MANY_ROWS", "Tối đa 1000 dòng mỗi lần.");

  const { getPool } = await import("@/lib/data");
  const pool = getPool();
  const codes = [...new Set(rows.map((r) => r.code))];
  const found = await pool.query<{ id: string; code: string }>(
    `select id,code from monitor.instrument where project_id=$1 and code = any($2::text[])`, [projectId, codes],
  );
  const byCode = new Map(found.rows.map((i) => [i.code, i.id]));
  const readings: ManualReading[] = [];
  for (const r of rows) {
    const id = byCode.get(r.code);
    if (!id) continue;
    readings.push(typeCode === "settlement"
      ? { instrumentId: id, zM: r.z, note: r.note }
      : { instrumentId: id, xM: r.x, yM: r.y, zM: r.z, note: r.note });
  }
  if (readings.length === 0) return jsonError(400, "NO_MATCHING_POINTS", "Không điểm nào khớp mã trong hệ thống.");
  const input: ManualEntryInput = {
    projectId, typeCode, cycleNo, surveyedAt, actor: s.sub, readings,
  };
  const saved = await submitManualEntry(input);
  return NextResponse.json({ ok: true, ...saved, rows: readings.length, skipped: rows.length - readings.length });
});
