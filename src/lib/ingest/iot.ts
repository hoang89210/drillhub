import type { IotReading } from "@/lib/domain/types";

/**
 * IoT ingest contract — DECISIONS #8 (LOCKED):
 *   POST /api/iot/ingest  (alias /api/ingest/iot)   header x-api-key
 *   {"device_id": str, "readings": [{ts, lat, lon, depth_m, rop_m_h, torque_knm, pressure_bar, rpm,
 *                                     status: drilling|idle|moving|maintenance|down|offline}]}   max 500
 *   -> 202 {received, accepted, rejected, duplicates, errors[{index, field, reason, message}]};
 *      400 bad payload/unknown device; 401 key; 413 too big. Duplicates are part of `rejected`.
 * Pure validation (no I/O) so it is unit-testable against QA's fixtures/iot/cases.json.
 */
export const MAX_READINGS = 500;
export const MAX_BODY_BYTES = 1024 * 1024; // 500 readings ≈ 100 KB; anything ≥ 1 MB is not a valid batch
/** DECISIONS #8 statuses + down/offline (QA 11:58: aligned with drill.rig.status). Lowercase only. */
export const INGEST_STATUSES = ["drilling", "idle", "moving", "maintenance", "down", "offline"] as const;
const DEVICE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
/** ISO 8601 with an explicit zone (Z or ±hh:mm). No zone => rejected (never guessed as server-local). */
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const MAX_FUTURE_MS = 10 * 60_000;
const MIN_TS = Date.parse("2020-01-01T00:00:00Z");

const NUM_FIELDS: { key: string; to: keyof IotReading; min: number; max: number }[] = [
  { key: "lat", to: "lat", min: -90, max: 90 },
  { key: "lon", to: "lon", min: -180, max: 180 },
  { key: "depth_m", to: "depth", min: 0, max: 3000 },
  { key: "rop_m_h", to: "rop", min: 0, max: 1000 },
  { key: "torque_knm", to: "torque", min: 0, max: 100_000 },
  { key: "pressure_bar", to: "pressure", min: 0, max: 10_000 },
  { key: "rpm", to: "rpm", min: 0, max: 10_000 },
];

export interface IotItemError {
  index: number;
  field?: string;
  /** "invalid" (failed validation) or "duplicate" (same device + ts already in this batch / stored; first kept). */
  reason: "invalid" | "duplicate";
  message: string;
}

export type IotParse =
  | { ok: false; status: 400 | 413; error: string; message: string }
  | { ok: true; deviceId: string; readings: Omit<IotReading, "rigCode">[]; indexes: number[]; errors: IotItemError[]; received: number };

/** Validate a raw request body (string). Item-level problems reject only that reading. */
export function parseIotBody(raw: string, now: Date = new Date()): IotParse {
  if (raw.length > MAX_BODY_BYTES) return { ok: false, status: 413, error: "PAYLOAD_TOO_LARGE", message: `Body quá lớn (tối đa ${MAX_BODY_BYTES / 1024} KB).` };
  if (!raw.trim()) return { ok: false, status: 400, error: "EMPTY_BODY", message: "Body rỗng." };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: "INVALID_JSON", message: "Body không phải JSON hợp lệ." };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, error: "INVALID_BODY", message: 'Body phải là object {"device_id", "readings": [...]}.' };
  }
  const b = body as Record<string, unknown>;
  if (typeof b.device_id !== "string" || !DEVICE_ID_RE.test(b.device_id)) {
    return { ok: false, status: 400, error: "INVALID_DEVICE_ID", message: "device_id phải là chuỗi 1–64 ký tự [A-Za-z0-9._:-]." };
  }
  if (!Array.isArray(b.readings)) return { ok: false, status: 400, error: "INVALID_READINGS", message: "readings phải là mảng." };
  if (b.readings.length === 0) return { ok: false, status: 400, error: "EMPTY_READINGS", message: "readings rỗng." };
  if (b.readings.length > MAX_READINGS) {
    return { ok: false, status: 413, error: "TOO_MANY_READINGS", message: `Tối đa ${MAX_READINGS} readings mỗi lần (nhận ${b.readings.length}). Không ghi gì.` };
  }

  const errors: IotItemError[] = [];
  const out: Omit<IotReading, "rigCode">[] = [];
  const seen = new Set<string>();
  const indexes: number[] = [];
  b.readings.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push({ index, reason: "invalid", message: "reading phải là object." });
      return;
    }
    const r = item as Record<string, unknown>;
    if (typeof r.ts !== "string" || !TS_RE.test(r.ts.trim())) {
      errors.push({ index, reason: "invalid", field: "ts", message: "ts phải là ISO 8601 có múi giờ (vd 2026-11-27T04:30:00Z hoặc +07:00)." });
      return;
    }
    const t = Date.parse(r.ts.trim());
    if (!Number.isFinite(t)) {
      errors.push({ index, reason: "invalid", field: "ts", message: "ts không phải thời điểm hợp lệ." });
      return;
    }
    if (t > now.getTime() + MAX_FUTURE_MS || t < MIN_TS) {
      errors.push({ index, reason: "invalid", field: "ts", message: "ts ở tương lai (> 10 phút) hoặc quá cũ (< 2020)." });
      return;
    }
    const reading: Record<string, unknown> = { ts: new Date(t).toISOString() };
    for (const f of NUM_FIELDS) {
      const v = r[f.key];
      if (typeof v !== "number" || !Number.isFinite(v)) {
        errors.push({ index, reason: "invalid", field: f.key, message: `${f.key} phải là số.` });
        return;
      }
      if (v < f.min || v > f.max) {
        errors.push({ index, reason: "invalid", field: f.key, message: `${f.key} ngoài phạm vi ${f.min}–${f.max}.` });
        return;
      }
      reading[f.to] = v;
    }
    if (typeof r.status !== "string" || !(INGEST_STATUSES as readonly string[]).includes(r.status)) {
      errors.push({ index, reason: "invalid", field: "status", message: `status phải là một trong ${INGEST_STATUSES.join("|")}.` });
      return;
    }
    reading.status = r.status;
    const key = reading.ts as string;
    if (seen.has(key)) {
      // Lead 12:07 (Q-IOT7): same device + timestamp => keep the first, reject the rest as "duplicate".
      errors.push({ index, field: "ts", reason: "duplicate", message: "Trùng (device_id, ts) — giữ bản ghi đầu tiên." });
      return;
    }
    seen.add(key);
    out.push(reading as unknown as Omit<IotReading, "rigCode">); // only whitelisted fields (no mass assignment)
    indexes.push(index);
  });
  return { ok: true, deviceId: b.device_id, readings: out, indexes, errors, received: b.readings.length };
}

/** Constant-time compare of the x-api-key header (exact match, no trimming / case folding). */
export function checkApiKey(given: string | null, expected: string | undefined): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
