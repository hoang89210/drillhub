import type { IotDeviceConfig, IotField, IotFieldMapEntry } from "@/lib/domain/types";

/**
 * Vendor field mapping for IoT payloads (admin > Nguồn dữ liệu > IoT). A device can send its own
 * field names/units; on ingest they are renamed + converted to the system fields of DECISIONS #8
 * BEFORE the normal validation runs, so all range/type checks still apply.
 */
export interface IotFieldSpec {
  key: IotField;
  label: string;
  /** System unit (what is stored). */
  unit: string;
  /** Accepted vendor units => factor to multiply into the system unit. */
  units: Record<string, number>;
  numeric: boolean;
}

export const IOT_FIELDS: IotFieldSpec[] = [
  { key: "ts", label: "Thời điểm đo (ISO 8601 có múi giờ)", unit: "ISO 8601", units: { "ISO 8601": 1 }, numeric: false },
  { key: "lat", label: "Vĩ độ", unit: "° WGS84", units: { "° WGS84": 1 }, numeric: true },
  { key: "lon", label: "Kinh độ", unit: "° WGS84", units: { "° WGS84": 1 }, numeric: true },
  { key: "depth_m", label: "Độ sâu mũi khoan", unit: "m", units: { m: 1, ft: 0.3048, cm: 0.01 }, numeric: true },
  { key: "rop_m_h", label: "Tốc độ khoan (ROP)", unit: "m/h", units: { "m/h": 1, "m/min": 60, "ft/h": 0.3048 }, numeric: true },
  { key: "torque_knm", label: "Mô-men xoắn", unit: "kN·m", units: { "kN·m": 1, "N·m": 0.001, "ft·lbf": 0.0013558179483 }, numeric: true },
  { key: "pressure_bar", label: "Áp lực", unit: "bar", units: { bar: 1, kPa: 0.01, MPa: 10, psi: 0.0689475729 }, numeric: true },
  { key: "rpm", label: "Vòng quay", unit: "vòng/phút", units: { "vòng/phút": 1 }, numeric: true },
  { key: "status", label: "Trạng thái (drilling|idle|moving|maintenance|down|offline)", unit: "mã", units: { "mã": 1 }, numeric: false },
];

const SOURCE_RE = /^[A-Za-z0-9_.\- ]{1,64}$/;
export const DEFAULT_SILENCE_MINUTES = 15;

/** Validate + normalise a field map from the admin form. Returns errors (Vietnamese) or the clean map. */
export function validateFieldMap(input: unknown): { ok: true; map: Partial<Record<IotField, IotFieldMapEntry>> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const map: Partial<Record<IotField, IotFieldMapEntry>> = {};
  if (input == null) return { ok: true, map };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, errors: ["fieldMap phải là object."] };
  const usedSources = new Map<string, string>();
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const spec = IOT_FIELDS.find((f) => f.key === k);
    if (!spec) {
      errors.push(`Trường hệ thống không tồn tại: ${k}.`);
      continue;
    }
    const e = v as Partial<IotFieldMapEntry> | null;
    if (!e || typeof e !== "object") continue;
    const source = typeof e.source === "string" ? e.source.trim() : "";
    const unit = typeof e.unit === "string" && e.unit ? e.unit : spec.unit;
    if (!source) continue; // empty = identity
    if (!SOURCE_RE.test(source)) {
      errors.push(`${spec.key}: tên trường nguồn không hợp lệ (1–64 ký tự chữ/số . _ - khoảng trắng).`);
      continue;
    }
    if (!(unit in spec.units)) {
      errors.push(`${spec.key}: đơn vị "${unit}" không hỗ trợ (chọn: ${Object.keys(spec.units).join(", ")}).`);
      continue;
    }
    if (usedSources.has(source)) {
      errors.push(`Trường nguồn "${source}" được gán cho cả ${usedSources.get(source)} và ${spec.key}.`);
      continue;
    }
    usedSources.set(source, spec.key);
    if (source === spec.key && unit === spec.unit) continue; // identity — nothing to store
    map[spec.key] = { source, unit };
  }
  return errors.length ? { ok: false, errors } : { ok: true, map };
}

export function hasMapping(cfg: IotDeviceConfig | undefined): boolean {
  return !!cfg && Object.keys(cfg.fieldMap ?? {}).length > 0;
}

/**
 * Rename + convert one vendor reading into system field names/units. Unknown fields are left as-is
 * (the validator ignores them). Non-numeric values are passed through so validation reports them.
 */
export function mapReading(r: Record<string, unknown>, fieldMap: IotDeviceConfig["fieldMap"]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...r };
  for (const spec of IOT_FIELDS) {
    const m = fieldMap[spec.key];
    if (!m) continue;
    if (!(m.source in r)) continue;
    let v = r[m.source];
    const factor = spec.units[m.unit] ?? 1;
    if (spec.numeric && typeof v === "number" && Number.isFinite(v) && factor !== 1) v = Math.round(v * factor * 1e6) / 1e6;
    if (m.source !== spec.key) delete out[m.source];
    out[spec.key] = v;
  }
  return out;
}

/**
 * Apply a device's mapping to a raw body string. Returns the raw string unchanged when it isn't
 * a JSON object with a readings array (the validator then reports the exact problem).
 */
export function applyDeviceMapping(raw: string, devices: IotDeviceConfig[] | undefined): string {
  if (!devices?.length) return raw;
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return raw;
  const b = body as Record<string, unknown>;
  const cfg = devices.find((d) => d.deviceId === b.device_id);
  if (!hasMapping(cfg) || !Array.isArray(b.readings)) return raw;
  b.readings = b.readings.map((r) => (r && typeof r === "object" && !Array.isArray(r) ? mapReading(r as Record<string, unknown>, cfg!.fieldMap) : r));
  return JSON.stringify(b);
}
