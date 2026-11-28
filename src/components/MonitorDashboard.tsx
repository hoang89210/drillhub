"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { CycleOption, MonitorPoint, MonitorSummary, SummaryThreshold } from "@/lib/monitor/summary";

const COLOR: Record<number, string> = { 0: "#22c55e", 1: "#eab308", 2: "#f97316", 3: "#ef4444" };

function popupHtml(point: MonitorPoint): string {
  const values = point.values.map((v) =>
    `<li><b>${v.quantity}</b>: ${v.value.toFixed(2)} ${v.unit}${v.level ? ` (cấp ${v.level})` : ""}</li>`,
  ).join("");
  return `<div style="font:13px sans-serif;min-width:200px"><b>${point.code}</b> — ${point.typeCode}<br/>
    Cập nhật: ${point.latestDate ?? "chưa có"}<br/>Hệ tọa độ: ${point.crs}
    <ul style="padding-left:16px;margin:6px 0">${values || "<li>Chưa có giá trị tính</li>"}</ul></div>`;
}

export default function MonitorDashboard({
  summary, cycles = [], toDate, projectId,
}: {
  summary: MonitorSummary;
  cycles?: CycleOption[];
  toDate?: string;
  projectId?: string;
}) {
  const router = useRouter();
  const mapNode = useRef<HTMLDivElement | null>(null);
  const chartNode = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const chartRef = useRef<{ setOption: (o: unknown) => void; resize: () => void; dispose: () => void } | null>(null);
  // Default to a point that actually has a time series; otherwise the chart is blank.
  const [selected, setSelected] = useState<MonitorPoint | undefined>(
    () => summary.points.find((p) => (summary.series[p.id]?.length ?? 0) > 0 && p.values.length > 0) ?? summary.points[0],
  );
  const [basemap, setBasemap] = useState<"satellite" | "street">("satellite");

  useEffect(() => {
    if (!mapNode.current || !summary.points.some((p) => p.lat !== undefined && p.lon !== undefined)) return;
    let cancelled = false;
    let map: MapLibreMap | undefined;
    import("maplibre-gl").then(({ Map: MapCtor, Popup, NavigationControl, setWorkerUrl }) => {
      if (cancelled || !mapNode.current) return;
      // Next/Turbopack rewrites `import.meta.url` in the library, so its default worker URL 404s.
      // Use the worker copied into /public so the map loads without console errors.
      setWorkerUrl("/maplibre-gl-worker.mjs");
      const first = summary.points.find((p) => p.lat !== undefined && p.lon !== undefined)!;
      const center: [number, number] = [first.lon as number, first.lat as number];
      const style = {
        version: 8 as const,
        sources: {
          satellite: {
            type: "raster" as const,
            tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
            tileSize: 256,
            attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics",
          },
          street: {
            type: "raster" as const,
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap contributors",
          },
        },
        layers: [{ id: "base", type: "raster" as const, source: "satellite" }],
      };
      const m = new MapCtor({ container: mapNode.current, style, center, zoom: 15 });
      map = m;
      mapRef.current = m;
      m.addControl(new NavigationControl());
      m.on("load", () => {
        m.addSource("points", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: summary.points.filter((p) => p.lat !== undefined && p.lon !== undefined).map((p) => ({
              type: "Feature" as const,
              geometry: { type: "Point" as const, coordinates: [p.lon as number, p.lat as number] as [number, number] },
              properties: { code: p.code, color: COLOR[p.alertLevel ?? 0], html: popupHtml(p) },
            })),
          },
        });
        m.addLayer({
          id: "points-circle", type: "circle", source: "points",
          paint: {
            "circle-radius": 7, "circle-color": ["get", "color"],
            "circle-stroke-width": 2, "circle-stroke-color": "#ffffff",
          },
        });
        m.on("click", "points-circle", (event: unknown) => {
          const e = event as { features?: Array<{ properties?: Record<string, unknown>; geometry?: { coordinates: [number, number] } }> };
          const feature = e.features?.[0];
          if (!feature) return;
          new Popup().setLngLat(
            feature.geometry?.coordinates ?? center,
          ).setHTML(String(feature.properties?.html ?? "")).addTo(m);
          const code = String(feature.properties?.code ?? "");
          const point = summary.points.find((p) => p.code === code);
          if (point) setSelected(point);
        });
      });
    }).catch(() => undefined);
    return () => { cancelled = true; map?.remove(); mapRef.current = null; };
  }, [summary.points]);

  useEffect(() => {
    const style = {
      version: 8,
      sources: {
        satellite: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256 },
        street: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256 },
      },
      layers: [{ id: "base", type: "raster", source: basemap }],
    };
    mapRef.current?.setStyle(style as never);
  }, [basemap]);

  useEffect(() => {
    if (!chartNode.current || !selected) return;
    let cancelled = false;
    import("echarts").then((echarts) => {
      if (cancelled || !chartNode.current) return;
      const chart = echarts.init(chartNode.current);
      chartRef.current = chart;
      const rows = summary.series[selected.id] ?? [];
      const quantity = rows[0]?.quantity ?? selected.values[0]?.quantity ?? "value";
      const points = rows.filter((r) => r.quantity === quantity)
        .map((r) => [r.date, r.value] as [string, number]);
      const match = summary.thresholds.find((t: SummaryThreshold) =>
        t.quantity === quantity || (quantity === "vector_xy_mm" && t.quantity === "vector_xy"));
      const lineData = [match?.level1, match?.level2, match?.level3]
        .map((v, i) => v === undefined ? null : { yAxis: v, name: `Cấp ${i + 1}`, lineStyle: { color: COLOR[i + 1], type: "dashed" } })
        .filter(Boolean);
      chart.setOption({
        backgroundColor: "transparent",
        ...(points.length === 0
          ? { title: { text: "Chưa có số đo cho điểm này", left: "center", top: "middle", textStyle: { color: "#94a3b8", fontSize: 13 } } }
          : {}),
        tooltip: { trigger: "axis" },
        grid: { left: 55, right: 20, top: 30, bottom: 40 },
        xAxis: { type: "category", data: points.map((p) => p[0]) },
        yAxis: { type: "value", name: selected.values[0]?.unit ?? "" },
        series: [{
          type: "line", name: `${selected.code} · ${quantity}`, data: points.map((p) => p[1]),
          smooth: false, showSymbol: false, lineStyle: { color: "#38bdf8" },
          markLine: lineData.length ? { data: lineData, label: { formatter: "{b}" } } : undefined,
        }],
      });
    }).catch(() => undefined);
    return () => { cancelled = true; chartRef.current?.dispose(); chartRef.current = null; };
  }, [selected, summary.series, summary.thresholds]);

  const periodUrl = (date?: string) => {
    const q = new URLSearchParams();
    if (projectId) q.set("projectId", projectId);
    if (date) q.set("toDate", date);
    return `/dashboard?${q.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded bg-panel2 px-3 py-2">Tổng điểm: <b>{summary.counts.total}</b></span>
        <span className="rounded bg-panel2 px-3 py-2" style={{ color: COLOR[1] }}>Cấp 1: {summary.counts.level1}</span>
        <span className="rounded bg-panel2 px-3 py-2" style={{ color: COLOR[2] }}>Cấp 2: {summary.counts.level2}</span>
        <span className="rounded bg-panel2 px-3 py-2" style={{ color: COLOR[3] }}>Cấp 3: {summary.counts.level3}</span>
        <span className="rounded bg-panel2 px-3 py-2">Chu kỳ mới nhất: {summary.latestCycle ?? "—"}</span>
        <label className="ml-auto text-xs text-muted">Lũy kế đến kỳ
          <select className="input ml-2 w-48" value={toDate ?? ""} onChange={(e) => router.push(periodUrl(e.target.value || undefined))}>
            <option value="">Tất cả chu kỳ</option>
            {cycles.map((c) => (
              <option key={`${c.surveyedAt}-${c.typeCode}`} value={c.surveyedAt}>
                {c.surveyedAt}{c.cycleNo ? ` · CK${c.cycleNo}` : ""} · {c.typeCode}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Mặt bằng quan trắc</h2>
            <button className="rounded border border-line px-3 py-1 text-sm" onClick={() => setBasemap(basemap === "satellite" ? "street" : "satellite")}>
              {basemap === "satellite" ? "Ảnh vệ tinh" : "Bản đồ đường"}
            </button>
          </div>
          <div ref={mapNode} style={{ height: 460 }} className="rounded border border-line bg-panel" />
        </div>
        <div>
          <h2 className="mb-2 text-lg font-semibold">
            Biểu đồ {selected?.code ?? "—"} {selected?.values[0] ? `(${selected.values[0].quantity})` : ""}
          </h2>
          <div ref={chartNode} style={{ height: 460 }} className="rounded border border-line bg-panel" />
        </div>
      </div>
      <div className="rounded border border-line bg-panel p-3">
        <h2 className="mb-2 text-lg font-semibold">Điểm quan trắc</h2>
        <div className="grid gap-2 md:grid-cols-3 lg:grid-cols-4">
          {summary.points.map((p) => (
            <button key={p.id} onClick={() => setSelected(p)}
              className={`rounded border p-2 text-left text-sm ${selected?.id === p.id ? "border-accent" : "border-line"}`}>
              <span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ background: COLOR[p.alertLevel ?? 0] }} />
              <b>{p.code}</b> <span className="text-muted">{p.typeCode}</span>
              <div className="text-xs text-muted">{p.values.slice(0, 2).map((v) => `${v.quantity}=${v.value.toFixed(1)}${v.unit}`).join(" · ") || "chưa có số"}</div>
            </button>
          ))}
          {summary.points.length === 0 && <p className="text-muted">Chưa có dữ liệu. Hãy import workbook và seed dự án trước.</p>}
        </div>
      </div>
    </div>
  );
}
