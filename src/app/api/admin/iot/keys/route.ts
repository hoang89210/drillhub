import { NextResponse } from "next/server";
import { NO_STORE, readJson, requireAdmin } from "@/lib/admin/guard";
import { getLiveSnapshot } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";
import { generateDeviceKey } from "@/lib/ingest/deviceKeys";
import { newId } from "@/lib/util/id";

/**
 * POST {deviceId, label?} — create a per-device ingest key. The plaintext is in THIS response only
 * (no-store); the DB keeps sha256 + a display prefix. Never logged.
 */
export const POST = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const body = await readJson(req);
  if (body instanceof NextResponse) return body;
  const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
  const { repo, snap } = await getLiveSnapshot();
  const known = snap.rigs.some((r) => r.iotDeviceId === deviceId) || (snap.iotDevices ?? []).some((d) => d.deviceId === deviceId);
  if (!deviceId || !known) return jsonError(400, "UNKNOWN_DEVICE", "Thiết bị chưa có trong danh sách (gán iot_device_id cho máy qua Excel hoặc lưu cấu hình thiết bị trước).");
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 200) : undefined;
  const { key, prefix, hash } = generateDeviceKey();
  const rec = { id: newId(), deviceId, prefix, label: label || undefined, createdAt: new Date().toISOString(), createdBy: auth.sub };
  await repo.createIotKey(rec, hash);
  return NextResponse.json({ ok: true, key, record: rec, notice: "Chỉ hiển thị khoá này MỘT lần. Hệ thống chỉ lưu mã băm (hash)." }, { status: 201, headers: NO_STORE });
});
