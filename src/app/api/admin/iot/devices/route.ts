import { NextResponse } from "next/server";
import { NO_STORE, readJson, requireAdmin } from "@/lib/admin/guard";
import { getLiveSnapshot } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";
import { validateFieldMap } from "@/lib/ingest/iotMapping";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

const DEVICE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** POST {deviceId, label?, kind?, silenceMinutes, fieldMap?} — upsert the device config (0005). */
export const POST = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const body = await readJson(req);
  if (body instanceof NextResponse) return body;
  const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
  if (!DEVICE_ID_RE.test(deviceId)) return jsonError(400, "INVALID_DEVICE_ID", "device_id phải là chuỗi 1–64 ký tự [A-Za-z0-9._:-].");
  const kind = body.kind === "gateway" ? "gateway" : "device";
  const silence = Number(body.silenceMinutes ?? 15);
  if (!Number.isInteger(silence) || silence < 1 || silence > 10080) return jsonError(400, "INVALID_SILENCE", "Ngưỡng mất tín hiệu phải là số nguyên 1–10080 phút.");
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 200) : undefined;
  const fm = validateFieldMap(body.fieldMap);
  if (!fm.ok) return jsonError(400, "INVALID_FIELD_MAP", fm.errors.join(" "), { errors: fm.errors });
  const { repo } = await getLiveSnapshot();
  await repo.saveIotDevice({ deviceId, label: label || undefined, kind, silenceMinutes: silence, fieldMap: fm.map, updatedBy: auth.sub, updatedAt: new Date().toISOString() });
  // The silence threshold feeds the iot_silence rule: re-evaluate now.
  const { snap } = await getLiveSnapshot();
  const alerts = await runAlerts(repo, snap, todayBangkok());
  return NextResponse.json({ ok: true, deviceId, newAlerts: alerts.inserted.length }, { headers: NO_STORE });
});
