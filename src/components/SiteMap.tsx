"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { MapData, MapRig } from "@/lib/mapdata";

const RIG_COLOR: Record<string, string> = {
  drilling: "#22c55e",
  idle: "#f59e0b",
  moving: "#38bdf8",
  down: "#ef4444",
  offline: "#94a3b8",
  maintenance: "#a78bfa",
};
const RIG_LABEL: Record<string, string> = { drilling: "Đang khoan", idle: "Chờ", moving: "Di chuyển", down: "Hỏng", offline: "Mất kết nối", maintenance: "Bảo dưỡng" };
const HOLE_COLOR = { done: "#34d399", in_progress: "#38bdf8", not_started: "#e2e8f0" } as const;
const HOLE_LABEL = { done: "Xong", in_progress: "Đang khoan", not_started: "Chưa khoan" } as const;

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    sat: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Ảnh vệ tinh © Esri, Maxar, Earthstar Geographics",
    },
    labels: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
    },
    osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: "© OpenStreetMap contributors" },
  },
  layers: [
    { id: "sat", type: "raster", source: "sat" },
    { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": 0.85 } },
    { id: "osm", type: "raster", source: "osm", layout: { visibility: "none" } },
  ],
};

/** Build popup DOM with textContent only (codes/notes come from Excel/IoT — never innerHTML). */
function popupNode(title: string, rows: [string, string][], link?: { href: string; label: string }, warn?: string) {
  const root = document.createElement("div");
  root.className = "dh-pop";
  const h = document.createElement("div");
  h.className = "dh-pop-title";
  h.textContent = title;
  root.appendChild(h);
  if (warn) {
    const w = document.createElement("div");
    w.className = "dh-pop-warn";
    w.textContent = warn;
    root.appendChild(w);
  }
  for (const [k, v] of rows) {
    const r = document.createElement("div");
    r.className = "dh-pop-row";
    const a = document.createElement("span");
    a.textContent = k;
    const b = document.createElement("b");
    b.textContent = v;
    r.append(a, b);
    root.appendChild(r);
  }
  if (link) {
    const a = document.createElement("a");
    a.href = link.href;
    a.textContent = link.label;
    a.className = "dh-pop-link";
    root.appendChild(a);
  }
  return root;
}

function ago(min?: number) {
  if (min == null) return "—";
  if (min < 60) return `${min} phút trước`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} giờ ${min % 60} phút trước`;
  return `${Math.floor(min / 1440)} ngày trước`;
}

function rigPopup(r: MapRig) {
  return popupNode(
    `Máy ${r.code}`,
    [
      ["Trạng thái", RIG_LABEL[r.status] ?? r.status],
      ["Hố đang khoan", r.hole ?? "—"],
      ["Độ sâu (IoT)", r.depth != null ? `${r.depth.toLocaleString("vi-VN")} m` : "—"],
      ["ROP", r.rop != null ? `${r.rop.toLocaleString("vi-VN")} m/h` : "—"],
      ["Tín hiệu cuối", ago(r.minutesAgo)],
      ["Nhà cung cấp", r.supplier || "—"],
      ["Toạ độ", `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`],
    ],
    { href: `/rigs/${encodeURIComponent(r.code)}`, label: "Xem chi tiết máy →" },
    r.outside ? `Ngoài vùng dự án ~${r.distanceOutM.toLocaleString("vi-VN")} m` : undefined,
  );
}

export default function SiteMap({ data, height = 520, compact = false }: { data: MapData; height?: number | string; compact?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [base, setBase] = useState<"sat" | "osm">("sat");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({ container: el.current, style: STYLE, attributionControl: { compact: true }, cooperativeGestures: compact, maxZoom: 19 });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    if (!compact) map.addControl(new maplibregl.FullscreenControl(), "top-right");

    const rigPts = data.rigs.map((r) => [r.lon, r.lat] as [number, number]);
    // compact (rig detail): frame the rig(s) plus holes within ~2 km, not the whole project
    const near = (p: [number, number]) => rigPts.some((q) => Math.hypot((p[0] - q[0]) * 104_000, (p[1] - q[1]) * 111_000) < 2000);
    const pts: [number, number][] =
      compact && rigPts.length
        ? [...rigPts, ...data.holes.map((h) => [h.lon, h.lat] as [number, number]).filter(near)]
        : [...data.boundary, ...data.holes.map((h) => [h.lon, h.lat] as [number, number]), ...rigPts];
    if (pts.length) {
      const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      map.fitBounds(bounds, { padding: compact ? 30 : 60, duration: 0, maxZoom: 16 });
    } else map.jumpTo({ center: [105.8, 21.02], zoom: 11 });

    const markers: maplibregl.Marker[] = [];
    map.on("load", () => {
      if (data.boundary.length >= 3) {
        const ring = [...data.boundary, data.boundary[0]];
        map.addSource("boundary", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } } });
        map.addLayer({ id: "boundary-fill", type: "fill", source: "boundary", paint: { "fill-color": "#38bdf8", "fill-opacity": 0.1 } });
        map.addLayer({ id: "boundary-glow", type: "line", source: "boundary", paint: { "line-color": "#0c4a6e", "line-width": 5, "line-opacity": 0.6 } });
        map.addLayer({ id: "boundary-line", type: "line", source: "boundary", paint: { "line-color": "#7dd3fc", "line-width": 2, "line-dasharray": [3, 2] } });
      }
      if (data.alignment.length >= 2) {
        map.addSource("alignment", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: data.alignment } } });
        map.addLayer({ id: "alignment-casing", type: "line", source: "alignment", paint: { "line-color": "#451a03", "line-width": 6, "line-opacity": 0.6 }, layout: { "line-cap": "round", "line-join": "round" } });
        map.addLayer({ id: "alignment", type: "line", source: "alignment", paint: { "line-color": "#fbbf24", "line-width": 3 }, layout: { "line-cap": "round", "line-join": "round" } });
      }
      map.addSource("trails", {
        type: "geojson",
        data: { type: "FeatureCollection", features: data.rigs.filter((r) => r.trail.length > 1).map((r) => ({ type: "Feature", properties: { outside: r.outside }, geometry: { type: "LineString", coordinates: r.trail } })) },
      });
      map.addLayer({ id: "trails", type: "line", source: "trails", paint: { "line-color": ["case", ["get", "outside"], "#f87171", "#e2e8f0"], "line-width": 2, "line-opacity": 0.8, "line-dasharray": [1, 1.5] } });
      map.addSource("holes", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: data.holes.map((h) => ({ type: "Feature", properties: { ...h, color: HOLE_COLOR[h.status] }, geometry: { type: "Point", coordinates: [h.lon, h.lat] } })),
        },
      });
      map.addLayer({
        id: "holes",
        type: "circle",
        source: "holes",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 8],
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#0b1220",
          "circle-stroke-width": 2,
        },
      });
      const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "280px", className: "dh-popup" });
      map.on("click", "holes", (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const code = String(f.properties.code);
        const h = data.holes.find((x) => x.code === code);
        if (!h) return;
        popup
          .setLngLat([h.lon, h.lat])
          .setDOMContent(
            popupNode(
              `Hố ${h.code}`,
              [
                ["Trạng thái", HOLE_LABEL[h.status]],
                ["Độ sâu", `${h.depth.toLocaleString("vi-VN")} / ${h.design.toLocaleString("vi-VN")} m (${Math.round(h.pct)}%)`],
                ["Lý trình", h.chainage ?? "—"],
                ["Máy", h.rig ?? "—"],
              ],
              { href: `/boreholes/${encodeURIComponent(h.code)}`, label: "Xem hố khoan →" },
            ),
          )
          .addTo(map);
      });
      map.on("mouseenter", "holes", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "holes", () => (map.getCanvas().style.cursor = ""));

      for (const r of data.rigs) {
        const m = document.createElement("button");
        m.type = "button";
        m.className = `dh-rig${r.outside ? " dh-rig-out" : ""}`;
        m.style.setProperty("--c", RIG_COLOR[r.status] ?? "#94a3b8");
        m.title = `Máy ${r.code}`;
        const dot = document.createElement("span");
        dot.className = "dh-rig-dot";
        const label = document.createElement("span");
        label.textContent = r.code;
        m.append(dot, label);
        const pop = new maplibregl.Popup({ offset: 18, maxWidth: "300px", className: "dh-popup" }).setDOMContent(rigPopup(r));
        markers.push(new maplibregl.Marker({ element: m, anchor: "bottom" }).setLngLat([r.lon, r.lat]).setPopup(pop).addTo(map));
      }
      setReady(true);
    });

    const focus = (e: Event) => {
      const d = (e as CustomEvent<{ lon: number; lat: number }>).detail;
      map.flyTo({ center: [d.lon, d.lat], zoom: 16, speed: 1.6 });
    };
    window.addEventListener("drillhub:focus", focus);
    return () => {
      window.removeEventListener("drillhub:focus", focus);
      markers.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
    };
  }, [data, compact]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setLayoutProperty("sat", "visibility", base === "sat" ? "visible" : "none");
    map.setLayoutProperty("labels", "visibility", base === "sat" ? "visible" : "none");
    map.setLayoutProperty("osm", "visibility", base === "osm" ? "visible" : "none");
  }, [base, ready]);

  const outside = data.rigs.filter((r) => r.outside);
  return (
    <div className="relative overflow-hidden rounded-lg border border-line" style={{ height }}>
      <div className="absolute inset-0">
        <div ref={el} style={{ width: "100%", height: "100%" }} />
      </div>
      <div className="absolute left-2 top-2 flex overflow-hidden rounded-md border border-white/10 bg-slate-950/80 text-xs shadow-lg backdrop-blur">
        {(["sat", "osm"] as const).map((b) => (
          <button key={b} type="button" onClick={() => setBase(b)} className={`px-2.5 py-1.5 font-semibold ${base === b ? "bg-sky-600 text-white" : "text-slate-300 hover:text-white"}`}>
            {b === "sat" ? "Vệ tinh" : "Bản đồ"}
          </button>
        ))}
      </div>
      {outside.length ? (
        <div className="absolute left-1/2 top-2 -translate-x-1/2 rounded-md border border-red-400/40 bg-red-950/85 px-3 py-1.5 text-xs font-semibold text-red-200 shadow-lg">
          ⚠ {outside.length} máy ngoài vùng dự án (&gt; {data.geofenceBufferM} m): {outside.map((r) => r.code).join(", ")}
        </div>
      ) : null}
      <div className={`${compact ? "hidden" : ""} absolute bottom-7 right-2 rounded-md border border-white/10 bg-slate-950/80 px-3 py-2 text-[11px] leading-5 text-slate-200 shadow-lg backdrop-blur`}>
        <div className="mb-0.5 font-semibold text-slate-100">Chú giải</div>
        {!compact
          ? Object.entries(RIG_LABEL).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: RIG_COLOR[k] }} /> Máy: {v}
              </div>
            ))
          : null}
        {(Object.keys(HOLE_COLOR) as (keyof typeof HOLE_COLOR)[]).map((k) => (
          <div key={k} className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-slate-900" style={{ background: HOLE_COLOR[k] }} /> Hố: {HOLE_LABEL[k]}
          </div>
        ))}
        <div className="flex items-center gap-2">
          <span className="inline-block h-0 w-4 border-t-2 border-dashed border-sky-300" /> Ranh giới dự án (geofence)
        </div>
        {data.alignment.length ? (
          <div className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-4 bg-amber-400" /> Tuyến
          </div>
        ) : null}
      </div>
    </div>
  );
}
