import type { AlertEvent, AlertRule, DataSnapshot, IotReading, LatLon } from "@/lib/domain/types";
import { delayPct, holeDelays, holeProgress, projectDelay } from "@/lib/metrics";
import { pointInPolygon, distanceToPolygonEdgeM, pointOnPolygonEdge } from "@/lib/util/geo";
import { newId } from "@/lib/util/id";
import { round } from "@/lib/util/random";

export interface EvaluateOptions {
  asOf: string; // business date (Asia/Bangkok)
  now: Date; // wall clock (IoT freshness, continuous stop)
}

type Draft = Pick<AlertEvent, "entity" | "dedupeKey" | "message" | "value" | "threshold">;

// ---------------------------------------------------------------------------
// Pure predicates (one per rule). Boundary semantics: strict ">" / "<" — a value exactly
// at the threshold does NOT alert. These are what QA's boundary_cases.json exercises.
// ---------------------------------------------------------------------------
export const predicates = {
  progressDelay(plannedM: number, actualM: number, thresholdPct: number, minPlannedM = 0): boolean {
    if (!(plannedM > 0) || plannedM < minPlannedM) return false;
    const d = delayPct(plannedM, actualM);
    return d != null && d > thresholdPct + 1e-9;
  },
  rigStopped(stopMinutes: number, hours: number): boolean {
    return stopMinutes > hours * 60;
  },
  lowCoreRecovery(pct: number | null | undefined, minPct: number): boolean {
    return pct != null && pct < minPct;
  },
  sptAboveMax(n: number | null | undefined, maxN: number): boolean {
    return n != null && n > maxN;
  },
  sptRefusalShallow(refusal: boolean | undefined, depthM: number | null | undefined, refusalDepthM: number): boolean {
    return !!refusal && depthM != null && depthM < refusalDepthM;
  },
  /** N drop (%) vs the nearest overlying SPT in the same soil type; strict >. */
  sptDrop(n: number | null | undefined, prevSameTypeN: number | null | undefined, dropPct: number): boolean {
    return n != null && prevSameTypeN != null && prevSameTypeN > 0 && ((prevSameTypeN - n) / prevSameTypeN) * 100 > dropPct + 1e-9;
  },
  /** DECISIONS #5: abnormal = refusal at depth < 5 m OR drop > 50% vs nearest overlying same type OR N > 50. */
  sptAbnormal(
    t: { n: number | null | undefined; refusal?: boolean; depthM?: number | null; prevSameTypeN?: number | null },
    p: { refusalDepthM: number; dropPct: number; maxN: number } = { refusalDepthM: 5, dropPct: 50, maxN: 50 },
  ): boolean {
    return (
      predicates.sptRefusalShallow(t.refusal, t.depthM, p.refusalDepthM) ||
      predicates.sptAboveMax(t.n, p.maxN) ||
      predicates.sptDrop(t.n, t.prevSameTypeN, p.dropPct)
    );
  },
  overDesignDepth(actualM: number, designM: number, toleranceM = 0): boolean {
    return actualM > designM + toleranceM + 1e-9;
  },
  /** DECISIONS 11:55: only rigs in status "drilling" (QA's older oracle also included "moving"). */
  iotSilent(minutesSinceLast: number, rigStatus: string, minutes: number, statuses: readonly string[] = ["drilling"]): boolean {
    return statuses.includes(rigStatus) && minutesSinceLast > minutes;
  },
  lowRqd(pct: number | null | undefined, minPct: number): boolean {
    return pct != null && pct < minPct;
  },
  /** Outside the polygon => alert. On the edge/vertex counts as inside. Invalid coords (e.g. lat/lon swapped) => outside. */
  outsideGeofence(p: LatLon, boundary: LatLon[], bufferM = 0): boolean {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return true;
    if (pointInPolygon(p, boundary) || pointOnPolygonEdge(p, boundary)) return false;
    return distanceToPolygonEdgeM(p, boundary) > bufferM + 1e-6; // strict >, float-safe
  },
};

/**
 * Evaluate all enabled rules against a snapshot -> alert drafts as events (status "open").
 * Pure, no I/O; persistence/dedupe/auto-resolve live in services.runAlerts.
 */
export function evaluateAlerts(snap: DataSnapshot, rules: AlertRule[], opts: EvaluateOptions): AlertEvent[] {
  const out: AlertEvent[] = [];
  const createdAt = opts.now.toISOString();
  for (const rule of rules) {
    if (!rule.enabled) continue;
    for (const d of evaluateRule(snap, rule, opts)) {
      out.push({ ...d, id: newId(), ruleId: rule.id, kind: rule.kind, severity: rule.severity, date: opts.asOf, createdAt, status: "open" });
    }
  }
  return out;
}

function num(rule: AlertRule, key: string, fallback: number): number {
  const v = rule.params[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function latestReading(iot: IotReading[], rigCode: string): IotReading | undefined {
  let best: IotReading | undefined;
  for (const r of iot) if (r.rigCode === rigCode && (!best || r.ts > best.ts)) best = r;
  return best;
}

/** Continuous stop (minutes) from IoT: time since the rig last reported drilling/moving, if it is currently stopped. */
export function iotStopMinutes(iot: IotReading[], rigCode: string, now: Date): number {
  const rs = iot.filter((r) => r.rigCode === rigCode && r.status).sort((a, b) => b.ts.localeCompare(a.ts));
  if (!rs.length || rs[0].status === "drilling" || rs[0].status === "moving") return 0;
  const lastActive = rs.find((r) => r.status === "drilling" || r.status === "moving");
  const since = lastActive ? Date.parse(lastActive.ts) : Date.parse(rs[rs.length - 1].ts);
  return Math.max(0, (now.getTime() - since) / 60_000);
}

export function evaluateRule(snap: DataSnapshot, rule: AlertRule, { asOf, now }: EvaluateOptions): Draft[] {
  switch (rule.kind) {
    case "progress_delay": {
      const x = num(rule, "thresholdPct", 20);
      const minP = num(rule, "minPlannedM", 5);
      const out: Draft[] = [];
      const pd = projectDelay(snap, asOf);
      if (predicates.progressDelay(pd.plannedM, pd.actualM, x, minP)) {
        out.push({
          entity: "project",
          dedupeKey: "progress_delay|project",
          message: `Dự án chậm ${pd.delayPct}% (kế hoạch ${pd.plannedM} m, thực tế ${pd.actualM} m; ngưỡng ${x}%).`,
          value: pd.delayPct ?? undefined,
          threshold: x,
        });
      }
      for (const h of holeDelays(snap, asOf)) {
        if (!predicates.progressDelay(h.plannedM, h.actualM, x, minP)) continue;
        out.push({
          entity: `hole:${h.code}`,
          dedupeKey: `progress_delay|hole:${h.code}`,
          message: `Hố ${h.code} chậm ${h.delayPct}% (kế hoạch ${h.plannedM} m, thực tế ${h.actualM} m; ngưỡng ${x}%).`,
          value: h.delayPct ?? undefined,
          threshold: x,
        });
      }
      return out;
    }
    case "rig_stopped": {
      const n = num(rule, "hours", 2);
      const out: Draft[] = [];
      for (const rig of snap.rigs) {
        if (rig.status === "maintenance") continue; // planned. DECISIONS 12:27: down/offline COUNT as stopped
        const fromIot = iotStopMinutes(snap.iot, rig.code, now);
        const todays = snap.sessions.filter((s) => s.rigCode === rig.code && s.date === asOf);
        const fromSessions = Math.max(0, ...todays.map((s) => s.downHours * 60));
        const minutes = Math.max(fromIot, fromSessions);
        if (!predicates.rigStopped(minutes, n)) continue;
        const reasons = [...new Set(todays.map((s) => s.downReason).filter(Boolean))];
        out.push({
          entity: `rig:${rig.code}`,
          dedupeKey: `rig_stopped|${rig.code}`,
          message: `Máy ${rig.code} dừng ${round(minutes / 60, 1)} giờ liên tục (ngưỡng ${n} giờ)${reasons.length ? ` — ${reasons.join(", ")}` : ""}.`,
          value: round(minutes / 60, 2),
          threshold: n,
        });
      }
      return out;
    }
    case "low_core_recovery": {
      const min = num(rule, "minPct", 85);
      return snap.coreRuns
        .filter((c) => predicates.lowCoreRecovery(c.recoveryPct, min))
        .map((c) => ({
          entity: `hole:${c.boreholeCode}`,
          dedupeKey: `low_core_recovery|${c.boreholeCode}|${c.fromDepth}`,
          message: `Hố ${c.boreholeCode}, ${c.fromDepth}–${c.toDepth} m: core recovery ${c.recoveryPct}% < ${min}%.`,
          value: c.recoveryPct,
          threshold: min,
        }));
    }
    case "low_rqd": {
      const min = num(rule, "minPct", 25);
      return snap.coreRuns
        .filter((c) => predicates.lowRqd(c.rqd, min))
        .map((c) => ({
          entity: `hole:${c.boreholeCode}`,
          dedupeKey: `low_rqd|${c.boreholeCode}|${c.fromDepth}`,
          message: `Hố ${c.boreholeCode}, ${c.fromDepth}–${c.toDepth} m: RQD ${c.rqd}% < ${min}%.`,
          value: c.rqd ?? undefined,
          threshold: min,
        }));
    }
    case "spt_anomaly": {
      const refusalDepth = num(rule, "refusalDepthM", 5);
      const dropPct = num(rule, "dropPct", 50);
      const maxN = num(rule, "maxN", 50);
      const out: Draft[] = [];
      const layerAt = (hole: string, depth: number) =>
        snap.soilLayers.find((l) => l.boreholeCode === hole && depth >= l.fromDepth && depth < l.toDepth);
      const soilType = (hole: string, depth: number) => {
        const l = layerAt(hole, depth);
        return l ? l.layerCode || l.description : undefined;
      };
      const byHole = new Map<string, typeof snap.sptTests>();
      for (const t of snap.sptTests) byHole.set(t.boreholeCode, [...(byHole.get(t.boreholeCode) ?? []), t]);
      for (const [hole, tests] of byHole) {
        const sorted = [...tests].sort((a, b) => a.depth - b.depth);
        sorted.forEach((t, i) => {
          if (predicates.sptRefusalShallow(t.refusal, t.depth, refusalDepth)) {
            out.push({
              entity: `hole:${hole}`,
              dedupeKey: `spt_anomaly|${hole}|${t.depth}|refusal`,
              message: `Hố ${hole}: SPT chối${t.raw ? ` (${t.raw})` : ""} ở ${t.depth} m < ${refusalDepth} m.`,
              value: t.depth,
              threshold: refusalDepth,
            });
          }
          if (predicates.sptAboveMax(t.n, maxN)) {
            out.push({
              entity: `hole:${hole}`,
              dedupeKey: `spt_anomaly|${hole}|${t.depth}|max`,
              message: `Hố ${hole}: SPT N=${t.n} > ${maxN} tại ${t.depth} m.`,
              value: t.n,
              threshold: maxN,
            });
          }
          // Nearest overlying SPT in the same soil type (other types in between are skipped).
          const typeB = soilType(hole, t.depth);
          const prev = typeB === undefined ? undefined : sorted.slice(0, i).reverse().find((p) => soilType(hole, p.depth) === typeB);
          if (prev && predicates.sptDrop(t.n, prev.n, dropPct)) {
            const drop = ((prev.n - t.n) / prev.n) * 100;
            out.push({
              entity: `hole:${hole}`,
              dedupeKey: `spt_anomaly|${hole}|${t.depth}|drop`,
              message: `Hố ${hole}: SPT N giảm ${round(drop, 0)}% (từ ${prev.n} ở ${prev.depth} m xuống ${t.n} ở ${t.depth} m) trong cùng lớp đất ${typeB}.`,
              value: round(drop, 1),
              threshold: dropPct,
            });
          }
        });
      }
      return out;
    }
    case "over_design_depth": {
      const tol = num(rule, "toleranceM", 0);
      return holeProgress(snap.boreholes, snap.sessions)
        .filter((h) => predicates.overDesignDepth(h.currentDepth, h.designDepth, tol))
        .map((h) => ({
          entity: `hole:${h.code}`,
          dedupeKey: `over_design_depth|${h.code}`,
          message: `Hố ${h.code} đã khoan ${h.currentDepth} m, vượt độ sâu thiết kế ${h.designDepth} m${tol ? ` (dung sai ${tol} m)` : ""}.`,
          value: h.currentDepth,
          threshold: h.designDepth + tol,
        }));
    }
    case "iot_silence": {
      const ruleMinutes = num(rule, "minutes", 15);
      const out: Draft[] = [];
      for (const rig of snap.rigs) {
        // Per-device threshold (admin > Nguồn dữ liệu > IoT, 0005) overrides the rule's N minutes.
        const dev = rig.iotDeviceId ? snap.iotDevices?.find((d) => d.deviceId === rig.iotDeviceId) : undefined;
        const minutes = dev && Number.isFinite(dev.silenceMinutes) && dev.silenceMinutes > 0 ? dev.silenceMinutes : ruleMinutes;
        const last = latestReading(snap.iot, rig.code);
        const ageMin = last ? (now.getTime() - Date.parse(last.ts)) / 60_000 : Infinity;
        if (!predicates.iotSilent(ageMin, rig.status, minutes)) continue;
        out.push({
          entity: `rig:${rig.code}`,
          dedupeKey: `iot_silence|${rig.code}`,
          message: last ? `Máy ${rig.code} không gửi dữ liệu IoT ${Math.round(ageMin)} phút (ngưỡng ${minutes} phút).` : `Máy ${rig.code} chưa có dữ liệu IoT nào.`,
          value: Number.isFinite(ageMin) ? Math.round(ageMin) : undefined,
          threshold: minutes,
        });
      }
      return out;
    }
    case "geofence": {
      if (snap.project.boundary.length < 3) return [];
      const bufferM = num(rule, "bufferM", 200);
      const out: Draft[] = [];
      for (const rig of snap.rigs) {
        const last = latestReading(snap.iot, rig.code);
        if (!last || !predicates.outsideGeofence({ lat: last.lat, lon: last.lon }, snap.project.boundary, bufferM)) continue;
        const distM = Math.round(distanceToPolygonEdgeM({ lat: last.lat, lon: last.lon }, snap.project.boundary));
        out.push({
          entity: `rig:${rig.code}`,
          dedupeKey: `geofence|${rig.code}`,
          message: `Máy ${rig.code} ở ngoài vùng dự án ~${distM} m (ngưỡng ${bufferM} m) tại (${last.lat.toFixed(5)}, ${last.lon.toFixed(5)}).`,
          value: distM,
          threshold: bufferM,
        });
      }
      return out;
    }
  }
}
