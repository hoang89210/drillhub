/**
 * Domain model for DrillHub. Dates are "YYYY-MM-DD" strings in Asia/Bangkok; timestamps
 * are ISO-8601 strings. Coordinates are WGS84. Names mirror the `drill` schema (supabase/).
 */

export type LatLon = { lat: number; lon: number };

export interface Project {
  id: string;
  code: string;
  name: string;
  client: string; // tổng thầu EPC
  startDate: string;
  endDate: string;
  /** Project boundary polygon (WGS84 ring) used for geofencing. */
  boundary: LatLon[];
  /** Optional alignment polyline (e.g. metro route) for display. */
  alignment?: LatLon[];
  /** project.is_demo: simulated data -> banner everywhere. */
  isDemo?: boolean;
}

export interface Site {
  id: string;
  code: string;
  name: string;
}

export const RIG_STATUSES = ["drilling", "idle", "down", "moving", "offline", "maintenance"] as const;
export type RigStatus = (typeof RIG_STATUSES)[number];

export interface Rig {
  code: string; // ma_may, unique
  supplier: string; // nha_cung_cap
  rigType?: string; // loai_may
  iotDeviceId?: string; // iot_device_id (maps IoT ingest device_id -> rig)
  status: RigStatus;
  /** Newest IoT position/time (only moves forward: out-of-order readings never move a rig back). */
  lastSeenAt?: string;
  lastLat?: number;
  lastLon?: number;
}

export type Crs = "WGS84" | "VN2000";

export interface Borehole {
  code: string; // ma_ho, unique per project
  siteCode?: string;
  crs: Crs; // he_toa_do
  /** Raw x/y as given (WGS84: x=lon, y=lat; VN2000: metres, not converted in the MVP). */
  x: number;
  y: number;
  /** WGS84 position; undefined for VN2000 rows until a conversion exists. */
  lat?: number;
  lon?: number;
  elevation?: number; // cao_do
  designDepth: number; // m
  plannedStart?: string;
  plannedEnd?: string;
  groundwaterDepth?: number; // m (mực nước ngầm)
  chainage?: string; // lý trình, e.g. "Km12+350"
}

export type Shift = "day" | "night";

export interface DrillSession {
  id: string;
  date: string;
  shift: Shift;
  boreholeCode: string;
  rigCode: string;
  fromDepth: number;
  toDepth: number;
  runHours: number;
  downHours: number;
  downReason?: string;
}

export interface SoilLayer {
  id: string;
  boreholeCode: string;
  fromDepth: number;
  toDepth: number;
  description: string;
  layerCode?: string; // ky_hieu_lop
}

export interface SptTest {
  id: string;
  boreholeCode: string;
  depth: number; // do_sau (m)
  n1?: number | null;
  n2?: number | null;
  n3?: number | null;
  n: number; // integer 0..100 (refusal stored as 50)
  refusal: boolean;
  raw?: string; // original text, e.g. "50/15cm", "R"
  note?: string;
}

export interface CoreRun {
  id: string;
  boreholeCode: string;
  fromDepth: number;
  toDepth: number;
  recoveryPct: number; // core recovery %
  rqd?: number | null; // %
}

export interface IotReading {
  rigCode: string;
  ts: string;
  lat: number;
  lon: number;
  depth?: number;
  rop?: number; // m/h
  torque?: number; // kN·m
  pressure?: number; // bar
  rpm?: number;
  status?: "drilling" | "idle" | "moving" | "maintenance" | "down" | "offline";
}

export const ALERT_KINDS = [
  "progress_delay",
  "rig_stopped",
  "low_core_recovery",
  "low_rqd",
  "spt_anomaly",
  "over_design_depth",
  "iot_silence",
  "geofence",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export type Severity = "info" | "warning" | "critical";
export type AlertStatus = "open" | "ack" | "resolved";

export interface AlertRule {
  id: string;
  kind: AlertKind;
  name: string;
  enabled: boolean;
  severity: Severity;
  params: Record<string, number>;
}

export interface AlertEvent {
  id: string;
  ruleId: string;
  kind: AlertKind;
  severity: Severity;
  /** e.g. "rig:KD-01", "hole:BH-03", "project". */
  entity: string;
  /** Same key => same alert, never raised twice. */
  dedupeKey: string;
  message: string;
  value?: number;
  threshold?: number;
  date: string;
  createdAt: string;
  /** DECISIONS 11:55: open | ack | resolved; one non-resolved event per dedupe_key. */
  status: AlertStatus;
  ackAt?: string;
  ackBy?: string;
  resolvedAt?: string;
  resolvedBy?: string; // email, or "auto" when the condition cleared
}

export type SendStatus = "pending" | "sent" | "failed" | "dry_run";

export interface DailyReportRecord {
  id: string;
  date: string;
  createdAt: string;
  recipients: string[];
  provider: string;
  status: SendStatus;
  isTest: boolean;
  error?: string;
  providerMessageId?: string;
  html?: string;
}

/** Everything the metrics/alerts/report engines need, as one plain snapshot. */
export interface DataSnapshot {
  project: Project;
  sites: Site[];
  rigs: Rig[];
  boreholes: Borehole[];
  sessions: DrillSession[];
  soilLayers: SoilLayer[];
  sptTests: SptTest[];
  coreRuns: CoreRun[];
  iot: IotReading[];
  /** Per-device IoT config (0005). Missing/empty => defaults (silence = rule minutes, identity mapping). */
  iotDevices?: IotDeviceConfig[];
}

// ---- Admin: data sources (migration 0005) ----

/** System IoT fields a vendor payload can be mapped onto (DECISIONS #8 names). */
export type IotField = "depth_m" | "rop_m_h" | "torque_knm" | "pressure_bar" | "rpm" | "lat" | "lon" | "status" | "ts";

export interface IotFieldMapEntry {
  /** Field name in the vendor's reading object (e.g. "Depth", "bit_depth_ft"). */
  source: string;
  /** Unit the vendor sends; converted to the system unit on ingest. */
  unit: string;
}

/** Per-device configuration (drill.iot_device). The rig link itself stays on drill.rig.iot_device_id. */
export interface IotDeviceConfig {
  deviceId: string;
  label?: string;
  kind: "device" | "gateway";
  /** IoT-silence threshold for this device (minutes). Default = the iot_silence rule (15). */
  silenceMinutes: number;
  fieldMap: Partial<Record<IotField, IotFieldMapEntry>>;
  updatedAt?: string;
  updatedBy?: string;
}

/** A per-device ingest API key. Only the hash is stored; the plaintext is shown once at creation. */
export interface IotApiKeyRecord {
  id: string;
  deviceId: string;
  /** Non-secret prefix shown in lists (e.g. "dhk_ab12cd34"). */
  prefix: string;
  label?: string;
  createdAt: string;
  createdBy: string;
  revokedAt?: string;
  revokedBy?: string;
  lastUsedAt?: string;
}

export type ImportSheetKey = "rigs" | "boreholes" | "sessions" | "soil" | "spt" | "core";

/**
 * Excel column mapping: which worksheet feeds which system sheet, and which source header feeds
 * which system column (keys = template column keys, e.g. "code", "designDepth").
 */
export interface ImportMapping {
  sheets?: Partial<Record<ImportSheetKey, string>>;
  columns?: Partial<Record<ImportSheetKey, Record<string, string>>>;
}

export interface ImportMappingProfile {
  id: string;
  name: string;
  mapping: ImportMapping;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredImportFile {
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  bytes: Uint8Array;
}
