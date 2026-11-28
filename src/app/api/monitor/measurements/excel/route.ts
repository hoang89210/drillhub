import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { MAX_UPLOAD_BYTES } from "@/lib/ingest/fileGuard";
import { isManualType, type ManualEntryInput, type ManualReading } from "@/lib/monitor/manualEntry";
import { parseEntrySheet } from "@/lib/monitor/entryExcel";
import { submitManualEntry } from "@/lib/monitor/server";
import { evaluateProjectAlerts } from "@/lib/monitor/alerts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Upload a flat Excel measurement sheet. dryRun=true returns the mapped readings for preview. */
export const POST = safe(async (req: Request) => {
  const session = await requirePermission("import");
  if (session instanceof Response) return session;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "BAD_FORM", "Gửi multipart/form-data.");
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(400, "NO_FILE", "Thiếu file Excel.");
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return jsonError(413, "FILE_TOO_LARGE", "File Excel phải 1 byte–4 MB.");

  const projectId = String(form.get("projectId") ?? "");
  const typeCode = String(form.get("typeCode") ?? "");
  const cycleNo = Number(form.get("cycleNo"));
  const surveyedAt = String(form.get("surveyedAt") ?? "");
  const dryRun = String(form.get("dryRun") ?? "") === "true";
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !isManualType(typeCode) ||
    !Number.isInteger(cycleNo) || cycleNo < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu projectId/loại đo/chu kỳ/ngày hợp lệ.");
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const parsed = parseEntrySheet(wb, form.get("sheet") ? String(form.get("sheet")) : undefined);
  if (parsed.readings.length === 0) return jsonError(400, "NO_READINGS", "Không đọc được số đo từ Excel (cần cột mã điểm).");
  if (parsed.readings.length > 500) return jsonError(413, "TOO_MANY_READINGS", "Tối đa 500 điểm mỗi lần nhập.");

  const instruments = await getPool().query<{ id: string; code: string }>(
    "select id,code from monitor.instrument where project_id=$1 and type_code=$2", [projectId, typeCode],
  );
  const byCode = new Map(instruments.rows.map((i) => [i.code.trim().toUpperCase(), i.id]));
  const readings: ManualReading[] = [];
  const unknown: string[] = [];
  for (const r of parsed.readings) {
    const id = byCode.get(r.code.trim().toUpperCase());
    if (!id) { unknown.push(r.code); continue; }
    const { code: _code, ...rest } = r;
    void _code;
    readings.push({ ...rest, instrumentId: id });
  }
  if (readings.length === 0) return jsonError(400, "NO_MATCH", "Không khớp mã điểm nào trong dự án.", {
    headers: parsed.headers, unknown: unknown.slice(0, 20),
  });
  if (dryRun) {
    return NextResponse.json({
      ok: true, dryRun: true, matched: readings.length, unknown, headers: parsed.headers,
      readings: readings.slice(0, 30), allReadings: readings,
    });
  }

  const input: ManualEntryInput = {
    projectId, typeCode, cycleNo, surveyedAt,
    surveyor: form.get("surveyor") ? String(form.get("surveyor")) : undefined,
    actor: session.sub, readings,
  };
  const saved = await submitManualEntry(input);
  const alerts = await evaluateProjectAlerts(projectId, session.sub);
  return NextResponse.json({ ok: true, dryRun: false, ...saved, matched: readings.length, unknown, alerts });
});
