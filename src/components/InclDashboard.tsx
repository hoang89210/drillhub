"use client";

import { useEffect, useRef, useState } from "react";

interface Cycle { id: string; cycleNo: number; surveyedAt: string }
interface Instrument { id: string; code: string; location_desc: string | null }
interface Reading {
  depthM: number; aPlus?: number; aMinus?: number; bPlus?: number; bMinus?: number; status: string;
}
interface Derived { quantity: string; depthM?: number; direction?: string; value: number; unit: string }
interface ProfileData {
  instruments: Instrument[]; cycles: Cycle[]; instrumentId?: string;
  cycleNo?: number; surveyedAt?: string; readings: Reading[]; derived: Derived[];
}

const diff = (r: Reading, axis: "A" | "B"): number | undefined => {
  const plus = axis === "A" ? r.aPlus : r.bPlus;
  const minus = axis === "A" ? r.aMinus : r.bMinus;
  return plus === undefined || minus === undefined ? undefined : plus - minus;
};

export default function InclDashboard({ initialProjectId }: { initialProjectId: string }) {
  const [projectId, setProjectId] = useState(initialProjectId);
  const [projects, setProjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [data, setData] = useState<ProfileData>({ instruments: [], cycles: [], readings: [], derived: [] });
  const [instrumentId, setInstrumentId] = useState("");
  const [cycleNo, setCycleNo] = useState<number | undefined>();
  const [compareNo, setCompareNo] = useState<number | undefined>();
  const [compare, setCompare] = useState<ProfileData | null>(null);
  const [message, setMessage] = useState("");
  const chartNode = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/monitor/projects")
      .then((r) => r.json())
      .then((d) => {
        const list = (d.projects ?? []) as Array<{ id: string; code: string; name: string }>;
        setProjects(list);
        if (!projectId && list[0]) setProjectId(list[0].id);
      })
      .catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    fetch(`/api/monitor/incl-profiles?projectId=${projectId}`)
      .then((r) => r.json())
      .then((d: ProfileData) => {
        if (cancelled) return;
        setData(d);
        setInstrumentId(d.instrumentId ?? "");
        setCycleNo(d.cycleNo);
        setMessage(d.instruments.length === 0 ? "Dự án chưa có điểm inclinometer." : "");
      })
      .catch(() => { if (!cancelled) setMessage("Không tải được dữ liệu inclinometer."); });
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    if (!instrumentId) return;
    const q = new URLSearchParams({ projectId, instrumentId });
    if (cycleNo !== undefined) q.set("cycleNo", String(cycleNo));
    fetch(`/api/monitor/incl-profiles?${q}`)
      .then((r) => r.json())
      .then((d: ProfileData) => { setData(d); setCycleNo(d.cycleNo); })
      .catch(() => setMessage("Không tải được profile."));
  }, [projectId, instrumentId, cycleNo]);

  useEffect(() => {
    if (!instrumentId || !compareNo) { queueMicrotask(() => setCompare(null)); return; }
    fetch(`/api/monitor/incl-profiles?projectId=${projectId}&instrumentId=${instrumentId}&cycleNo=${compareNo}`)
      .then((r) => r.json())
      .then((d: ProfileData) => setCompare(d))
      .catch(() => setCompare(null));
  }, [projectId, instrumentId, compareNo]);

  useEffect(() => {
    if (!chartNode.current || data.readings.length === 0) return;
    let cancelled = false;
    import("echarts").then((echarts) => {
      if (cancelled || !chartNode.current) return;
      const chart = echarts.init(chartNode.current);
      const series: Array<Record<string, unknown>> = [];
      const push = (rows: Reading[], name: string, axis: "A" | "B", dashed: boolean) => {
        const pts = rows
          .map((r) => [diff(r, axis), r.depthM] as [number | undefined, number])
          .filter((p): p is [number, number] => p[0] !== undefined);
        if (pts.length === 0) return;
        series.push({
          type: "line", name, data: pts, smooth: false, symbol: "circle", symbolSize: 4,
          lineStyle: { type: dashed ? "dashed" : "solid", width: dashed ? 1 : 2 },
        });
      };
      push(data.readings, `CK${data.cycleNo ?? "?"} · A`, "A", false);
      push(data.readings, `CK${data.cycleNo ?? "?"} · B`, "B", false);
      if (compare?.readings.length) {
        push(compare.readings, `CK${compare.cycleNo} · A`, "A", true);
        push(compare.readings, `CK${compare.cycleNo} · B`, "B", true);
      }
      chart.setOption({
        backgroundColor: "transparent",
        tooltip: { trigger: "axis", valueFormatter: (v: unknown) => Array.isArray(v) ? String(v[0]) : String(v) },
        legend: { top: 0, textStyle: { color: "#cbd5e1" } },
        grid: { left: 60, right: 30, top: 40, bottom: 40 },
        xAxis: { type: "value", name: "Chênh lệch A+/A−, B+/B− (đơn vị đầu đo)", nameLocation: "middle", nameGap: 26 },
        yAxis: { type: "value", name: "Độ sâu (m)", inverse: false },
        series,
      });
      return () => chart.dispose();
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [data.readings, data.cycleNo, compare]);

  const cycles = data.cycles ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded border border-line bg-panel p-4 md:grid-cols-5">
        <label className="text-xs text-muted">Dự án
          <select className="input mt-1 w-full" value={projectId} onChange={(e) => { setProjectId(e.target.value); setInstrumentId(""); setCycleNo(undefined); }}>
            <option value="">— chọn —</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Điểm INC
          <select className="input mt-1 w-full" value={instrumentId} onChange={(e) => setInstrumentId(e.target.value)}>
            <option value="">— chọn —</option>
            {(data.instruments ?? []).map((i) => (
              <option key={i.id} value={i.id}>{i.code}{i.location_desc ? ` — ${i.location_desc}` : ""}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">Chu kỳ
          <select className="input mt-1 w-full" value={cycleNo ?? ""} onChange={(e) => setCycleNo(e.target.value ? Number(e.target.value) : undefined)}>
            {cycles.map((c) => <option key={c.id} value={c.cycleNo}>CK{c.cycleNo} · {c.surveyedAt}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">So sánh với
          <select className="input mt-1 w-full" value={compareNo ?? ""} onChange={(e) => setCompareNo(e.target.value ? Number(e.target.value) : undefined)}>
            <option value="">Không so sánh</option>
            {cycles.filter((c) => c.cycleNo !== cycleNo).map((c) => (
              <option key={c.id} value={c.cycleNo}>CK{c.cycleNo} · {c.surveyedAt}</option>
            ))}
          </select>
        </label>
        <div className="flex items-end text-xs text-muted">Tổng độ sâu: <b className="ml-2">{data.readings.length}</b></div>
      </div>

      {message && <p className="text-sm text-muted">{message}</p>}
      <div className="rounded border border-line bg-panel p-3">
        <h2 className="mb-2 text-lg font-semibold">Profile chuyển dịch theo độ sâu</h2>
        <div ref={chartNode} style={{ height: 460 }} className="rounded border border-line bg-panel" />
      </div>

      {data.derived.length > 0 && (
        <div className="rounded border border-line bg-panel p-3">
          <h2 className="mb-2 text-lg font-semibold">Cực trị đã tính (có hệ số hiệu chuẩn)</h2>
          <table className="w-full text-xs">
            <thead className="text-muted"><tr><th className="p-2 text-left">Đại lượng</th><th>Độ sâu</th><th>Hướng</th><th>Giá trị</th></tr></thead>
            <tbody>
              {data.derived.map((d, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="p-2">{d.quantity}</td><td>{d.depthM ?? "—"}</td>
                  <td>{d.direction ?? "—"}</td><td><b>{d.value.toFixed(2)} {d.unit}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.derived.length === 0 && data.readings.length > 0 && (
        <p className="text-sm text-muted">
          Chỉ có số đọc thô: chưa nhập <code>scalePerUnit</code> từ phiếu hiệu chuẩn đầu đo nên chưa tính cực trị (không tự bịa hệ số).
        </p>
      )}

      <div className="overflow-x-auto rounded border border-line bg-panel">
        <table className="w-full text-xs">
          <thead className="text-muted">
            <tr><th className="p-2 text-left">Độ sâu (m)</th><th>A+</th><th>A−</th><th>B+</th><th>B−</th><th>ΔA</th><th>ΔB</th><th>TT</th></tr>
          </thead>
          <tbody>
            {data.readings.map((r) => (
              <tr key={r.depthM} className="border-t border-line">
                <td className="p-2">{r.depthM}</td>
                <td>{r.aPlus ?? "—"}</td><td>{r.aMinus ?? "—"}</td>
                <td>{r.bPlus ?? "—"}</td><td>{r.bMinus ?? "—"}</td>
                <td>{diff(r, "A") ?? "—"}</td><td>{diff(r, "B") ?? "—"}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
