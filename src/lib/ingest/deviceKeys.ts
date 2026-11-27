import { createHash, randomBytes } from "node:crypto";

/**
 * Per-device IoT ingest keys. Format: dhk_<8 hex prefix>_<43 base64url secret> (~256 bit).
 * Only sha256(key) is stored (drill.iot_api_key.key_hash); the plaintext is returned ONCE at
 * creation and never logged. High-entropy random keys => a fast hash is sufficient (no KDF needed).
 */
export const DEVICE_KEY_RE = /^dhk_[0-9a-f]{8}_[A-Za-z0-9_-]{43}$/;

export function generateDeviceKey(): { key: string; prefix: string; hash: string } {
  const prefix = `dhk_${randomBytes(4).toString("hex")}`;
  const key = `${prefix}_${randomBytes(32).toString("base64url")}`;
  return { key, prefix, hash: hashDeviceKey(key) };
}

export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(`drillhub-iot-key|${key}`).digest("hex");
}

export function looksLikeDeviceKey(s: string | null | undefined): s is string {
  return !!s && DEVICE_KEY_RE.test(s);
}
