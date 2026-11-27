import { NextResponse } from "next/server";
import { getLiveSnapshot } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";
import { MAX_BODY_BYTES, checkApiKey, parseIotBody } from "@/lib/ingest/iot";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/** DECISIONS #8 IoT ingest. Auth: header x-api-key = INGEST_API_KEY (never a query param). */
export const POST = safe(async (req: Request) => {
  const expected = process.env.INGEST_API_KEY;
  if (!expected) return jsonError(503, "NOT_CONFIGURED", "INGEST_API_KEY chưa được cấu hình.");
  if (!checkApiKey(req.headers.get("x-api-key"), expected)) return jsonError(401, "UNAUTHORIZED", "Thiếu hoặc sai x-api-key.");
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY_BYTES) return jsonError(413, "PAYLOAD_TOO_LARGE", `Body quá lớn (tối đa ${MAX_BODY_BYTES / 1024} KB).`);
  const raw = await req.text();
  const parsed = parseIotBody(raw);
  if (!parsed.ok) return jsonError(parsed.status, parsed.error, parsed.message);

  const { repo, snap } = await getLiveSnapshot();
  const rig = snap.rigs.find((r) => r.iotDeviceId === parsed.deviceId);
  if (!rig) return jsonError(400, "UNKNOWN_DEVICE", "device_id chưa được gán cho máy nào (Rigs.iot_device_id).", { accepted: 0, rejected: parsed.received });

  const flags = await repo.addIotReadings(parsed.readings.map((r) => ({ ...r, rigCode: rig.code })));
  const errors = [...parsed.errors];
  flags.forEach((ok, i) => {
    if (!ok) errors.push({ index: parsed.indexes[i], field: "ts", reason: "duplicate", message: "Đã có bản ghi cùng (device_id, ts) — giữ bản ghi đầu tiên." });
  });
  errors.sort((a, b) => a.index - b.index);
  const accepted = flags.filter(Boolean).length;
  const duplicates = errors.filter((e) => e.reason === "duplicate").length;
  // DECISIONS #7a: evaluate alerts right after each IoT batch.
  const after = await getLiveSnapshot();
  const alerts = await runAlerts(after.repo, after.snap, todayBangkok());
  return NextResponse.json(
    {
      device_id: parsed.deviceId,
      rig: rig.code,
      received: parsed.received,
      accepted,
      rejected: errors.length,
      duplicates,
      errors: errors.slice(0, 50),
      newAlerts: alerts.inserted.length,
    },
    { status: 202 },
  );
});
