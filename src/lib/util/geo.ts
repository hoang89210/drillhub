import type { LatLon } from "@/lib/domain/types";

/** Ray-casting point-in-polygon on lon/lat (fine for project-sized areas). */
export function pointInPolygon(p: LatLon, ring: LatLon[]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lon, yi = ring[i].lat;
    const xj = ring[j].lon, yj = ring[j].lat;
    const intersect = yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Great-circle distance in metres. */
export function haversineM(a: LatLon, b: LatLon): number {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Corridor polygon around a polyline: offsets each vertex left/right by halfWidthM
 * (simple miter-less buffer; good enough for a project geofence).
 */
export function corridorPolygon(line: LatLon[], halfWidthM: number): LatLon[] {
  const mPerDegLat = 111_320;
  const left: LatLon[] = [];
  const right: LatLon[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const mPerDegLon = mPerDegLat * Math.cos((line[i].lat * Math.PI) / 180);
    const dx = (b.lon - a.lon) * mPerDegLon;
    const dy = (b.lat - a.lat) * mPerDegLat;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len; // unit normal (metres)
    left.push({ lat: line[i].lat + (ny * halfWidthM) / mPerDegLat, lon: line[i].lon + (nx * halfWidthM) / mPerDegLon });
    right.push({ lat: line[i].lat - (ny * halfWidthM) / mPerDegLat, lon: line[i].lon - (nx * halfWidthM) / mPerDegLon });
  }
  return [...left, ...right.reverse()];
}

/** Point at fraction t (0..1) of a polyline's length, plus cumulative length in metres. */
export function pointAlong(line: LatLon[], t: number): { point: LatLon; distM: number } {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const d = haversineM(line[i - 1], line[i]);
    seg.push(d);
    total += d;
  }
  let target = Math.min(Math.max(t, 0), 1) * total;
  const distM = target;
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i] || i === seg.length - 1) {
      const f = seg[i] === 0 ? 0 : Math.min(target / seg[i], 1);
      const a = line[i], b = line[i + 1];
      return { point: { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }, distM };
    }
    target -= seg[i];
  }
  return { point: line[0], distM: 0 };
}

/** True when p lies on any polygon edge/vertex (within eps degrees). */
export function pointOnPolygonEdge(p: LatLon, ring: LatLon[], eps = 1e-12): boolean {
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    const cross = (b.lon - a.lon) * (p.lat - a.lat) - (b.lat - a.lat) * (p.lon - a.lon);
    if (Math.abs(cross) > eps) continue;
    if (p.lon >= Math.min(a.lon, b.lon) - eps && p.lon <= Math.max(a.lon, b.lon) + eps && p.lat >= Math.min(a.lat, b.lat) - eps && p.lat <= Math.max(a.lat, b.lat) + eps) return true;
  }
  return false;
}

/** Distance (m) from p to the nearest polygon edge (local equirectangular projection; fine at project scale). */
export function distanceToPolygonEdgeM(p: LatLon, ring: LatLon[]): number {
  const mLat = 111_320;
  const mLon = mLat * Math.cos((p.lat * Math.PI) / 180);
  let best = Infinity;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    const ax = (a.lon - p.lon) * mLon, ay = (a.lat - p.lat) * mLat;
    const bx = (b.lon - p.lon) * mLon, by = (b.lat - p.lat) * mLat;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.min(Math.max(-(ax * dx + ay * dy) / len2, 0), 1);
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
