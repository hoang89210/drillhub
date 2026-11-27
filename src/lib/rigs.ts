import type { IotReading } from "@/lib/domain/types";

export type TimelineStatus = "drilling" | "idle" | "moving" | "down" | "offline" | "maintenance" | "no_data";
export interface TimelineSegment {
  status: TimelineStatus;
  from: string; // ISO
  to: string; // ISO
  minutes: number;
}

/**
 * Rig status timeline from IoT readings in [from, to]. Each reading's status holds until the next
 * reading; a gap longer than `gapMin` (default 30 min) becomes "no_data" (same idea as iot_silence).
 * Readings without a status inherit the previous one ("drilling" if none yet).
 */
export function statusTimeline(iot: IotReading[], rigCode: string, from: Date, to: Date, gapMin = 30): TimelineSegment[] {
  const fromMs = from.getTime();
  const toMs = to.getTime();
  const rs = iot
    .filter((r) => r.rigCode === rigCode)
    .map((r) => ({ t: Date.parse(r.ts), s: r.status as TimelineStatus | undefined }))
    .filter((r) => Number.isFinite(r.t) && r.t <= toMs)
    .sort((a, b) => a.t - b.t);
  const raw: { status: TimelineStatus; a: number; b: number }[] = [];
  const push = (status: TimelineStatus, a: number, b: number) => {
    a = Math.max(a, fromMs);
    b = Math.min(b, toMs);
    if (b <= a) return;
    const last = raw[raw.length - 1];
    if (last && last.status === status && last.b === a) last.b = b;
    else raw.push({ status, a, b });
  };
  let prevStatus: TimelineStatus = "drilling";
  let cursor = fromMs;
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    const status: TimelineStatus = r.s ?? prevStatus;
    prevStatus = status;
    const next = rs[i + 1]?.t ?? toMs;
    if (r.t > cursor) push("no_data", cursor, r.t);
    const holdUntil = Math.min(next, r.t + gapMin * 60_000);
    push(status, r.t, holdUntil);
    if (holdUntil < next) push("no_data", holdUntil, next);
    cursor = next;
  }
  if (cursor < toMs) push("no_data", cursor, toMs);
  return raw.map((x) => ({ status: x.status, from: new Date(x.a).toISOString(), to: new Date(x.b).toISOString(), minutes: Math.round((x.b - x.a) / 60_000) }));
}

/** Minutes per status (for the "share of time" bar). */
export function timelineShare(segs: TimelineSegment[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of segs) out[s.status] = (out[s.status] ?? 0) + s.minutes;
  return out;
}

export const RIG_STATUS_COLOR: Record<string, string> = {
  drilling: "#22c55e",
  idle: "#f59e0b",
  moving: "#38bdf8",
  down: "#ef4444",
  offline: "#64748b",
  maintenance: "#a78bfa",
  no_data: "#1e293b",
};
export const TIMELINE_LABEL: Record<string, string> = {
  drilling: "Đang khoan",
  idle: "Chờ",
  moving: "Di chuyển",
  down: "Hỏng",
  offline: "Mất kết nối",
  maintenance: "Bảo dưỡng",
  no_data: "Không có dữ liệu",
};
