import { predicates } from "@/lib/alerts/engine";
import type { AlertRule, DataSnapshot, LatLon } from "@/lib/domain/types";
import { holeProgress, type HoleStatus } from "@/lib/metrics";
import { distanceToPolygonEdgeM } from "@/lib/util/geo";

/** Plain, serialisable map payload (server -> client SiteMap). */
export interface MapHole {
  code: string;
  lat: number;
  lon: number;
  status: HoleStatus;
  depth: number;
  design: number;
  pct: number;
  rig?: string;
  chainage?: string;
}
export interface MapRig {
  code: string;
  status: string;
  supplier: string;
  lat: number;
  lon: number;
  lastSeenAt?: string;
  minutesAgo?: number;
  hole?: string;
  depth?: number;
  rop?: number;
  /** Geofence result vs project boundary + buffer (rule "geofence"). */
  outside: boolean;
  distanceOutM: number;
  trail: [number, number][]; // [lon, lat], last few hours
}
export interface MapData {
  boundary: [number, number][];
  alignment: [number, number][];
  holes: MapHole[];
  rigs: MapRig[];
  /** Holes stored without a WGS84 point (VN2000 raw, not converted in MVP). */
  holesWithoutPosition: string[];
  geofenceBufferM: number;
  geofenceEnabled: boolean;
}

const ll = (p: LatLon): [number, number] => [p.lon, p.lat];

export function geofenceStatus(p: LatLon, boundary: LatLon[], bufferM: number) {
  if (boundary.length < 3) return { outside: false, distanceOutM: 0 };
  const outside = predicates.outsideGeofence(p, boundary, bufferM);
  const inPoly = !predicates.outsideGeofence(p, boundary, 0);
  return { outside, distanceOutM: inPoly ? 0 : Math.round(distanceToPolygonEdgeM(p, boundary)) };
}

export function buildMapData(snap: DataSnapshot, rules: AlertRule[], asOf: string, now = new Date()): MapData {
  const rule = rules.find((r) => r.kind === "geofence");
  const bufferM = Number(rule?.params.bufferM ?? 200);
  const prog = new Map(holeProgress(snap.boreholes, snap.sessions, asOf).map((h) => [h.code, h]));
  const holes: MapHole[] = [];
  const missing: string[] = [];
  for (const b of snap.boreholes) {
    const p = prog.get(b.code);
    if (b.lat == null || b.lon == null || b.crs === "VN2000") {
      missing.push(b.code);
      continue;
    }
    holes.push({ code: b.code, lat: b.lat, lon: b.lon, status: p?.status ?? "not_started", depth: p?.currentDepth ?? 0, design: b.designDepth, pct: p?.pct ?? 0, rig: p?.rigCode, chainage: b.chainage });
  }
  const trailFrom = now.getTime() - 6 * 3_600_000;
  const rigs: MapRig[] = [];
  for (const r of snap.rigs) {
    const readings = snap.iot.filter((x) => x.rigCode === r.code).sort((a, b) => a.ts.localeCompare(b.ts));
    const last = readings[readings.length - 1];
    const lat = last?.lat ?? r.lastLat;
    const lon = last?.lon ?? r.lastLon;
    if (lat == null || lon == null) continue;
    const seen = last?.ts ?? r.lastSeenAt;
    const hole = snap.sessions.filter((s) => s.rigCode === r.code).sort((a, b) => (a.date + a.shift).localeCompare(b.date + b.shift)).pop()?.boreholeCode;
    rigs.push({
      code: r.code,
      status: r.status,
      supplier: r.supplier,
      lat,
      lon,
      lastSeenAt: seen,
      minutesAgo: seen ? Math.max(0, Math.round((now.getTime() - Date.parse(seen)) / 60_000)) : undefined,
      hole,
      depth: last?.depth,
      rop: last?.rop,
      ...geofenceStatus({ lat, lon }, snap.project.boundary, bufferM),
      trail: readings.filter((x) => Date.parse(x.ts) >= trailFrom).map((x) => [x.lon, x.lat]),
    });
  }
  return {
    boundary: snap.project.boundary.map(ll),
    alignment: (snap.project.alignment ?? []).map(ll),
    holes,
    rigs,
    holesWithoutPosition: missing,
    geofenceBufferM: bufferM,
    geofenceEnabled: rule?.enabled ?? false,
  };
}
