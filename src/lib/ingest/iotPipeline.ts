import "server-only";
import { getLiveSnapshot, getRepository } from "@/lib/data";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";
import { looksLikeDeviceKey, hashDeviceKey } from "./deviceKeys";
import { MAX_BODY_BYTES, checkApiKey, parseIotBody } from "./iot";
import { applyDeviceMapping } from "./iotMapping";

export type IngestAuth = { kind: "global" } | { kind: "device"; keyId: string; deviceId: string } | { kind: "admin_test"; deviceId: string };
export interface PipelineResult {
  status: number;
  body: Record<string, unknown>;
}

const err = (status: number, error: string, message: string, extra?: Record<string, unknown>): PipelineResult => ({ status, body: { error, message, ...extra } });

/**
 * x-api-key accepts the project-wide INGEST_API_KEY (constant-time compare, exact) OR an active
 * per-device key (admin > Nguồn dữ liệu > IoT; only its hash is stored). A device key only works
 * for its own device_id. Keys are never accepted in the query string and never logged.
 */
export async function authenticateIngest(header: string | null): Promise<IngestAuth | PipelineResult> {
  const expected = process.env.INGEST_API_KEY;
  if (expected && checkApiKey(header, expected)) return { kind: "global" };
  if (looksLikeDeviceKey(header)) {
    const repo = await getRepository();
    const k = await repo.findIotKeyByHash(hashDeviceKey(header));
    if (k) return { kind: "device", keyId: k.id, deviceId: k.deviceId };
  }
  if (!expected && !header) return err(503, "NOT_CONFIGURED", "INGEST_API_KEY chưa được cấu hình và không có khoá thiết bị.");
  return err(401, "UNAUTHORIZED", "Thiếu hoặc sai x-api-key.");
}

/** Validate (after the device's field mapping), store, evaluate alerts. Shared by the ingest route and the admin "send test reading". */
export async function ingestIotBody(raw: string, auth: IngestAuth, opts: { dryRun?: boolean; now?: Date } = {}): Promise<PipelineResult> {
  if (raw.length > MAX_BODY_BYTES) return err(413, "PAYLOAD_TOO_LARGE", `Body quá lớn (tối đa ${MAX_BODY_BYTES / 1024} KB).`);
  const { repo, snap } = await getLiveSnapshot(opts.now);
  const mapped = applyDeviceMapping(raw, snap.iotDevices);
  const parsed = parseIotBody(mapped, opts.now);
  if (!parsed.ok) return err(parsed.status, parsed.error, parsed.message);
  if (auth.kind !== "global" && auth.deviceId !== parsed.deviceId) {
    return err(403, "DEVICE_MISMATCH", "Khoá này chỉ dùng cho thiết bị đã cấp — device_id không khớp.", { accepted: 0, rejected: parsed.received });
  }
  const rig = snap.rigs.find((r) => r.iotDeviceId === parsed.deviceId);
  if (!rig) return err(400, "UNKNOWN_DEVICE", "device_id chưa được gán cho máy nào (Rigs.iot_device_id).", { accepted: 0, rejected: parsed.received });
  if (auth.kind === "device") await repo.touchIotKey(auth.keyId, (opts.now ?? new Date()).toISOString());

  if (opts.dryRun) {
    return {
      status: 200,
      body: { dryRun: true, device_id: parsed.deviceId, rig: rig.code, received: parsed.received, valid: parsed.readings.length, rejected: parsed.errors.length, errors: parsed.errors.slice(0, 50), readings: parsed.readings.slice(0, 5) },
    };
  }
  const flags = await repo.addIotReadings(parsed.readings.map((r) => ({ ...r, rigCode: rig.code })));
  const errors = [...parsed.errors];
  flags.forEach((ok, i) => {
    if (!ok) errors.push({ index: parsed.indexes[i], field: "ts", reason: "duplicate", message: "Đã có bản ghi cùng (device_id, ts) — giữ bản ghi đầu tiên." });
  });
  errors.sort((a, b) => a.index - b.index);
  const accepted = flags.filter(Boolean).length;
  const duplicates = errors.filter((e) => e.reason === "duplicate").length;
  // DECISIONS #7a: evaluate alerts right after each IoT batch.
  const after = await getLiveSnapshot(opts.now);
  const alerts = await runAlerts(after.repo, after.snap, todayBangkok(), opts.now);
  return {
    status: 202,
    body: { device_id: parsed.deviceId, rig: rig.code, received: parsed.received, accepted, rejected: errors.length, duplicates, errors: errors.slice(0, 50), newAlerts: alerts.inserted.length },
  };
}
