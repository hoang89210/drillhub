import type { AlertKind, AlertRule } from "@/lib/domain/types";

export interface RuleParamSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const RULE_META: Record<AlertKind, { title: string; description: string; params: RuleParamSpec[] }> = {
  progress_delay: {
    title: "Chậm tiến độ",
    description: "Theo từng hố và cộng dồn dự án: (kế hoạch − thực tế)/kế hoạch > X%, chỉ xét khi kế hoạch ≥ M mét.",
    params: [
      { key: "thresholdPct", label: "Ngưỡng chậm X", unit: "%", min: 1, max: 100, step: 1 },
      { key: "minPlannedM", label: "Kế hoạch tối thiểu", unit: "m", min: 0, max: 1000, step: 1 },
    ],
  },
  rig_stopped: {
    title: "Máy dừng lâu",
    description: "Máy dừng liên tục quá N giờ trong ca (theo IoT; nếu không có IoT thì theo giờ dừng của ca trong ngày).",
    params: [{ key: "hours", label: "Số giờ dừng N", unit: "giờ", min: 0.25, max: 72, step: 0.25 }],
  },
  low_core_recovery: {
    title: "Core recovery thấp",
    description: "Hiệp lấy mẫu có core recovery dưới ngưỡng.",
    params: [{ key: "minPct", label: "Ngưỡng tối thiểu", unit: "%", min: 1, max: 100, step: 1 }],
  },
  low_rqd: {
    title: "RQD thấp",
    description: "Hiệp lấy mẫu có RQD dưới ngưỡng (mức thông tin).",
    params: [{ key: "minPct", label: "Ngưỡng RQD tối thiểu", unit: "%", min: 1, max: 100, step: 1 }],
  },
  spt_anomaly: {
    title: "SPT bất thường",
    description: "Chối (refusal) ở độ sâu < D m, HOẶC N giảm > P% so với lần SPT ngay trên trong cùng loại đất, HOẶC N > Nmax.",
    params: [
      { key: "refusalDepthM", label: "Độ sâu nông D", unit: "m", min: 0, max: 100, step: 0.5 },
      { key: "dropPct", label: "Mức giảm P", unit: "%", min: 1, max: 100, step: 1 },
      { key: "maxN", label: "Nmax", unit: "búa", min: 1, max: 100, step: 1 },
    ],
  },
  over_design_depth: {
    title: "Vượt độ sâu thiết kế",
    description: "Độ sâu đã khoan > độ sâu thiết kế + dung sai.",
    params: [{ key: "toleranceM", label: "Dung sai", unit: "m", min: 0, max: 50, step: 0.01 }],
  },
  iot_silence: {
    title: "Mất dữ liệu IoT",
    description: "Máy đang khoan (trạng thái drilling) nhưng không có dữ liệu IoT quá N phút.",
    params: [{ key: "minutes", label: "Số phút N", unit: "phút", min: 1, max: 10080, step: 1 }],
  },
  geofence: {
    title: "Máy ra ngoài vùng dự án",
    description: "Vị trí IoT mới nhất nằm ngoài ranh giới dự án quá B mét (điểm nằm trên ranh giới tính là bên trong; toạ độ không hợp lệ luôn cảnh báo).",
    params: [{ key: "bufferM", label: "Khoảng cách ngoài ranh B", unit: "m", min: 0, max: 100000, step: 10 }],
  },
};

/** Defaults: DECISIONS.md "Bổ sung 11:55" (configurable per project) + #5/#6 for SPT/delay. */
export const DEFAULT_RULES: AlertRule[] = [
  { id: "rule-progress", kind: "progress_delay", name: "Chậm tiến độ > 20%", enabled: true, severity: "warning", params: { thresholdPct: 20, minPlannedM: 5 } },
  { id: "rule-rig-stop", kind: "rig_stopped", name: "Máy dừng > 2 giờ liên tục trong ca", enabled: true, severity: "warning", params: { hours: 2 } },
  { id: "rule-core", kind: "low_core_recovery", name: "Core recovery < 85%", enabled: true, severity: "warning", params: { minPct: 85 } },
  { id: "rule-rqd", kind: "low_rqd", name: "RQD < 25%", enabled: true, severity: "info", params: { minPct: 25 } },
  { id: "rule-spt", kind: "spt_anomaly", name: "SPT bất thường", enabled: true, severity: "info", params: { refusalDepthM: 5, dropPct: 50, maxN: 50 } },
  { id: "rule-depth", kind: "over_design_depth", name: "Vượt độ sâu thiết kế > 0.5 m", enabled: true, severity: "critical", params: { toleranceM: 0.5 } },
  { id: "rule-iot", kind: "iot_silence", name: "Mất IoT > 15 phút (đang khoan)", enabled: true, severity: "warning", params: { minutes: 15 } },
  { id: "rule-geofence", kind: "geofence", name: "Ra ngoài geofence > 200 m", enabled: true, severity: "critical", params: { bufferM: 200 } },
];

/** Validate/clamp a rule update coming from the UI/API. Returns an error string or the clean rule. */
export function sanitizeRule(input: unknown, existing: AlertRule): AlertRule | string {
  if (!input || typeof input !== "object") return "Dữ liệu luật không hợp lệ";
  const r = input as Partial<AlertRule>;
  if (r.params !== undefined && (typeof r.params !== "object" || r.params === null || Array.isArray(r.params))) return "params phải là object";
  if (r.enabled !== undefined && typeof r.enabled !== "boolean") return "enabled phải là true/false";
  if (r.severity !== undefined && !["info", "warning", "critical"].includes(r.severity)) return "severity không hợp lệ";
  const meta = RULE_META[existing.kind];
  const params: Record<string, number> = { ...existing.params };
  for (const spec of meta.params) {
    const v = (r.params as Record<string, unknown> | undefined)?.[spec.key];
    if (v === undefined) continue;
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
      return `${meta.title}: "${spec.label}" phải trong khoảng ${spec.min}–${spec.max} ${spec.unit}`;
    }
    params[spec.key] = n;
  }
  const severity = r.severity && ["info", "warning", "critical"].includes(r.severity) ? r.severity : existing.severity;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 120) : existing.name;
  return { ...existing, name, severity, enabled: typeof r.enabled === "boolean" ? r.enabled : existing.enabled, params };
}
