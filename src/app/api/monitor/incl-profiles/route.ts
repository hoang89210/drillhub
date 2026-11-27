import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource } from "@/lib/data";
import { submitInclProfile } from "@/lib/monitor/server";
import type { InclProfileInput, InclProfileRow } from "@/lib/monitor/inclProfile";

export const dynamic = "force-dynamic";

const num = (v: unknown) => v === undefined || v === null || v === "" ? undefined : Number(v);

/** Raw inclinometer profile. `scalePerUnit` must come from the probe calibration, never guessed. */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const instrumentId = String(body.instrumentId ?? "");
  const cycleNo = Number(body.cycleNo);
  const surveyedAt = String(body.surveyedAt ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[0-9a-f-]{36}$/i.test(instrumentId) ||
    !Number.isInteger(cycleNo) || !/^\d{4}-\d{2}-\d{2}$/.test(surveyedAt)) {
    return jsonError(400, "BAD_ENTRY", "Thiếu projectId/điểm/chu kỳ/ngày hợp lệ.");
  }
  const raw = Array.isArray(body.rows) ? body.rows as Array<Record<string, unknown>> : [];
  if (raw.length === 0) return jsonError(400, "NO_ROWS", "Chưa có số đọc theo độ sâu.");
  if (raw.length > 500) return jsonError(413, "TOO_MANY_ROWS", "Tối đa 500 độ sâu mỗi kỳ.");
  const rows: InclProfileRow[] = raw.map((r) => ({
    depthM: Number(r.depthM), aPlus: num(r.aPlus), aMinus: num(r.aMinus),
    bPlus: num(r.bPlus), bMinus: num(r.bMinus),
    status: r.status === "obstructed" || r.status === "not_measured" || r.status === "invalid" ? r.status : "ok",
  }));
  if (rows.some((r) => !Number.isFinite(r.depthM))) return jsonError(400, "BAD_DEPTH", "Độ sâu không hợp lệ.");
  const scale = num(body.scalePerUnit);
  const input: InclProfileInput = {
    projectId, instrumentId, cycleNo, surveyedAt, actor: s.sub, rows,
    ...(scale !== undefined ? { scalePerUnit: scale } : {}),
  };
  const saved = await submitInclProfile(input);
  return NextResponse.json({ ok: true, ...saved, note: scale === undefined
    ? "Đã lưu số đọc thô; chưa tính cực trị vì chưa có hệ số hiệu chuẩn đầu đo." : undefined });
});
