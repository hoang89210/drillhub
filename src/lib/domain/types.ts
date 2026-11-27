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
}
