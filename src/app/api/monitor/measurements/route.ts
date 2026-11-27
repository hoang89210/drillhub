import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource } from "@/lib/data";
import { isManualType, type ManualEntryInput, type ManualReading } from "@/lib/monitor/manualEntry";
import { submitManualEntry } from "@/lib/monitor/server";
import { evaluateProjectAlerts } from "@/lib/monitor/alerts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export const POST = safe(async (req: Request) => {
  const session = await requirePermission("import");
  if (session instanceof Response) return session;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const typeCode = String(body.typeCode ?? "");
  const cycleNo = Number(body.cycleNo);
  const surveyedAt = String(body.surveyedAt ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !isManualType(typeCode) ||
    !Number.isInteger(cycleNo) || cycleNo < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu projectId/loại đo/chu kỳ/ngày hợp lệ.");
  }
  const rawReadings = Array.isArray(body.readings) ? body.readings as Array<Record<string, unknown>> : [];
  if (rawReadings.length === 0) return jsonError(400, "NO_READINGS", "Chưa có số đo nào.");
  if (rawReadings.length > 500) return jsonError(413, "TOO_MANY_READINGS", "Tối đa 500 điểm mỗi lần nhập.");

  const readings: ManualReading[] = rawReadings.map((r) => ({
    instrumentId: String(r.instrumentId ?? ""),
    xM: num(r.xM), yM: num(r.yM), zM: num(r.zM),
    direction: r.direction === "X" || r.direction === "Y" || r.direction === "A" || r.direction === "B" ? r.direction : undefined,
    dUpperMm: num(r.dUpperMm), dLowerMm: num(r.dLowerMm), hUpper: num(r.hUpper), hLower: num(r.hLower),
    depthFromTopM: num(r.depthFromTopM),
    lengthMm: num(r.lengthMm), widthMm: num(r.widthMm), elevationM: num(r.elevationM),
    method: r.method ? String(r.method) : undefined,
    note: r.note ? String(r.note) : undefined,
    status: r.status === "obstructed" || r.status === "not_measured" || r.status === "invalid" ? r.status : "ok",
  }));
  if (readings.some((r) => !/^[0-9a-f-]{36}$/i.test(r.instrumentId))) {
    return jsonError(400, "BAD_INSTRUMENT", "Mã điểm không hợp lệ.");
  }
  const input: ManualEntryInput = {
    projectId, typeCode, cycleNo, surveyedAt,
    surveyor: body.surveyor ? String(body.surveyor) : undefined,
    actor: session.sub, readings,
  };
  const saved = await submitManualEntry(input);
  const alerts = await evaluateProjectAlerts(projectId, session.sub);
  return NextResponse.json({ ok: true, ...saved, alerts });
});
