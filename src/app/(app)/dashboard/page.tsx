import Link from "next/link";
import Chart from "@/components/Chart";
import SiteMapLazy from "@/components/SiteMapLazy";
import StrataTable from "@/components/StrataTable";
import { HoleStatusBadge, Kpi, Panel, RIG_STATUS_LABEL, SeverityBadge, fmt } from "@/components/ui";
import { getLiveSnapshot } from "@/lib/data";
import { dashboardKpis, downtimeByReason, holeProgress, progressSeries, qualityByHole, rigProductivity } from "@/lib/metrics";
import { buildMapData } from "@/lib/mapdata";
import { runAlerts } from "@/lib/services";
import { formatDateVi, todayBangkok } from "@/lib/util/dates";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ hole?: string }> }) {
  const { hole } = await searchParams;
  const asOf = todayBangkok();
  const { repo, snap } = await getLiveSnapshot();
  await runAlerts(repo, snap, asOf); // lazy evaluation on open (DECISIONS #7)
  const SEV_RANK: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  const openAlerts = (await repo.listAlertEvents(500))
    .filter((e) => e.status !== "resolved")
    .sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9) || b.createdAt.localeCompare(a.createdAt));
  const mapData = buildMapData(snap, await repo.listAlertRules(), asOf);
  const k = dashboardKpis(snap, asOf);
  const series = progressSeries(snap, asOf);
  const rigs = rigProductivity(snap);
  const down = downtimeByReason(snap.sessions);
  const quality = qualityByHole(snap);
  const holes = holeProgress(snap.boreholes, snap.sessions, asOf);
  const selected = snap.boreholes.find((b) => b.code === hole) ?? snap.boreholes.find((b) => holes.find((h) => h.code === b.code)?.status === "in_progress") ?? snap.boreholes[0];

  const axis = { axisLine: { lineStyle: { color: "#334155" } }, splitLine: { lineStyle: { color: "#1e293b" } } };
  const progressOpt = {
    tooltip: { trigger: "axis" },
    legend: { data: ["Thực tế luỹ kế", "Kế hoạch luỹ kế", "Mét/ngày"], textStyle: { color: "#94a3b8" } },
    grid: { left: 50, right: 50, top: 40, bottom: 30 },
    xAxis: { type: "category", data: series.map((p) => formatDateVi(p.date).slice(0, 5)), ...axis },
    yAxis: [
      { type: "value", name: "m luỹ kế", ...axis },
      { type: "value", name: "m/ngày", ...axis, splitLine: { show: false } },
    ],
    series: [
      { name: "Thực tế luỹ kế", type: "line", data: series.map((p) => (p.date <= asOf ? p.actualCum : null)), smooth: true, lineStyle: { width: 3 }, color: "#38bdf8" },
      { name: "Kế hoạch luỹ kế", type: "line", data: series.map((p) => p.planCum), lineStyle: { type: "dashed" }, color: "#a3a3a3", symbol: "none" },
      { name: "Mét/ngày", type: "bar", yAxisIndex: 1, data: series.map((p) => (p.date <= asOf ? p.actualDay : null)), color: "#0ea5e955" },
    ],
  };
  const rigOpt = {
    tooltip: { trigger: "axis" },
    legend: { data: ["Mét khoan", "m/giờ chạy", "Hiệu suất %"], textStyle: { color: "#94a3b8" } },
    grid: { left: 50, right: 50, top: 40, bottom: 30 },
    xAxis: { type: "category", data: rigs.map((r) => r.rigCode), ...axis },
    yAxis: [
      { type: "value", name: "m", ...axis },
      { type: "value", name: "m/h · %", ...axis, splitLine: { show: false } },
    ],
    series: [
      { name: "Mét khoan", type: "bar", data: rigs.map((r) => r.meters), color: "#38bdf8" },
      { name: "m/giờ chạy", type: "line", yAxisIndex: 1, data: rigs.map((r) => r.metersPerRunHour), color: "#fbbf24" },
      { name: "Hiệu suất %", type: "line", yAxisIndex: 1, data: rigs.map((r) => r.utilizationPct), color: "#34d399" },
    ],
  };
  const downOpt = {
    tooltip: { trigger: "item", formatter: "{b}: {c} giờ ({d}%)" },
    series: [{ type: "pie", radius: ["40%", "70%"], data: down.map((d) => ({ name: d.reason, value: d.hours })), label: { color: "#cbd5e1" } }],
  };
  const qualityOpt = {
    tooltip: { trigger: "axis" },
    legend: { data: ["Core recovery TB %", "RQD TB %"], textStyle: { color: "#94a3b8" } },
    grid: { left: 40, right: 20, top: 40, bottom: 30 },
    xAxis: { type: "category", data: quality.map((q) => q.boreholeCode), ...axis },
    yAxis: { type: "value", max: 100, ...axis },
    series: [
      { name: "Core recovery TB %", type: "bar", data: quality.map((q) => q.avgRecovery), color: "#34d399" },
      { name: "RQD TB %", type: "bar", data: quality.map((q) => q.avgRqd), color: "#a78bfa" },
    ],
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Tổng quan dự án</h1>
          <div className="text-xs text-muted">
            Số liệu đến hết ngày {formatDateVi(asOf)} · kế hoạch {formatDateVi(snap.project.startDate)} – {formatDateVi(snap.project.endDate)} · {snap.project.client}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi
          label="Mét khoan luỹ kế"
          value={`${fmt(k.actualMeters, 0)} m`}
          sub={`Kế hoạch ${fmt(k.plannedMeters, 0)} / thiết kế ${fmt(k.designMeters, 0)} m`}
          bar={k.designMeters ? k.actualMeters / k.designMeters : undefined}
          marker={k.designMeters ? k.plannedMeters / k.designMeters : undefined}
        />
        <Kpi label="Tiến độ" value={Math.abs(k.delayPct) < 0.05 ? "0%" : k.delayPct > 0 ? `Chậm ${fmt(k.delayPct)}%` : `Vượt ${fmt(-k.delayPct)}%`} tone={k.delayPct > 20 ? "bad" : k.delayPct > 0 ? "warn" : "ok"} sub={Math.abs(k.delayPct) < 0.05 ? "Đúng kế hoạch (Σ mét)" : "so với kế hoạch (Σ mét)"} />
        <Kpi label="Hố khoan xong" value={`${k.holes.done}/${k.holes.total}`} sub={`${k.holes.inProgress} đang · ${k.holes.notStarted} chưa`} bar={k.holes.total ? k.holes.done / k.holes.total : undefined} />
        <Kpi
          label="Máy đang khoan"
          value={`${mapData.rigs.filter((r) => r.status === "drilling").length}/${snap.rigs.length}`}
          sub={mapData.rigs.some((r) => r.outside) ? <span className="text-red-300">{mapData.rigs.filter((r) => r.outside).length} máy ngoài vùng</span> : "Tất cả trong vùng dự án"}
        />
        <Kpi label="Mét hôm nay" value={`${fmt(k.todayMeters)} m`} sub={`Giờ dừng ${fmt(k.todayDownHours)} h`} />
        <Kpi label="Core recovery TB" value={k.avgRecovery == null ? "—" : `${fmt(k.avgRecovery)}%`} tone={k.avgRecovery != null && k.avgRecovery < 85 ? "warn" : undefined} />
        <Kpi label="RQD TB" value={k.avgRqd == null ? "—" : `${fmt(k.avgRqd)}%`} />
        <Kpi label="Cảnh báo chưa đóng" value={openAlerts.length} tone={openAlerts.some((a) => a.severity === "critical") ? "bad" : openAlerts.length ? "warn" : "ok"} sub={<Link href="/alerts" className="text-sky-300">Xem chi tiết →</Link>} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Bản đồ vệ tinh hiện trường" className="xl:col-span-2" right={<Link href="/map" className="text-xs text-sky-300">Mở bản đồ lớn →</Link>}>
          <SiteMapLazy data={mapData} height={420} compact />
        </Panel>
        <Panel title={`Cảnh báo chưa đóng (${openAlerts.length})`} right={<Link href="/alerts" className="text-xs text-sky-300">Tất cả →</Link>}>
          <ul className="max-h-[420px] space-y-1.5 overflow-auto text-sm">
            {openAlerts.slice(0, 14).map((a) => (
              <li key={a.id} className={`flex items-start gap-2 rounded-md px-2 py-1.5 ${a.severity === "critical" ? "bg-red-500/5" : ""}`}>
                <SeverityBadge s={a.severity} />
                <span className="text-[13px] leading-snug">
                  {a.message}
                  {a.status === "ack" ? <span className="ml-1 text-[11px] text-muted">(đã xác nhận)</span> : null}
                </span>
              </li>
            ))}
            {openAlerts.length === 0 ? <li className="text-muted">Không có cảnh báo.</li> : null}
          </ul>
        </Panel>
      </div>

      <Panel title="Tiến độ mét khoan: thực tế vs kế hoạch">
        <Chart option={progressOpt} height={300} />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Năng suất theo máy (toàn dự án)" className="xl:col-span-2">
          <Chart option={rigOpt} height={260} />
          <table className="tbl mt-3">
            <thead>
              <tr>
                <th>Máy</th>
                <th>Nhà cung cấp</th>
                <th>Trạng thái</th>
                <th className="num">Mét</th>
                <th className="num">Giờ chạy</th>
                <th className="num">Giờ dừng</th>
                <th className="num">m/giờ</th>
                <th className="num">m/ngày</th>
                <th className="num">Hiệu suất</th>
              </tr>
            </thead>
            <tbody>
              {rigs.map((r) => (
                <tr key={r.rigCode}>
                  <td className="font-semibold">
                    <Link href={`/rigs/${encodeURIComponent(r.rigCode)}`} className="text-sky-300">
                      {r.rigCode}
                    </Link>
                  </td>
                  <td className="text-muted">{r.supplier}</td>
                  <td>{RIG_STATUS_LABEL[r.status] ?? r.status}</td>
                  <td className="num">{fmt(r.meters)}</td>
                  <td className="num">{fmt(r.runHours)}</td>
                  <td className="num">{fmt(r.downHours)}</td>
                  <td className="num">{fmt(r.metersPerRunHour, 2)}</td>
                  <td className="num">{fmt(r.metersPerDay)}</td>
                  <td className="num">{fmt(r.utilizationPct)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Thời gian dừng theo lý do (giờ)">
          {down.length ? <Chart option={downOpt} height={300} /> : <div className="text-sm text-muted">Chưa có giờ dừng.</div>}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Chất lượng mẫu: core recovery & RQD theo hố">
          {quality.length ? <Chart option={qualityOpt} height={260} /> : <div className="text-sm text-muted">Chưa có dữ liệu lấy mẫu.</div>}
        </Panel>
        <Panel title="Tình trạng hố khoan" className="xl:col-span-2" right={<Link href="/boreholes" className="text-xs text-sky-300">Danh sách →</Link>}>
          <div className="max-h-[320px] overflow-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Hố</th>
                  <th>Lý trình</th>
                  <th>Trạng thái</th>
                  <th className="num">Hiện tại / thiết kế (m)</th>
                  <th className="num">%</th>
                  <th>Máy</th>
                  <th>Ngày gần nhất</th>
                </tr>
              </thead>
              <tbody>
                {holes.map((h) => {
                  const b = snap.boreholes.find((x) => x.code === h.code);
                  return (
                    <tr key={h.code}>
                      <td>
                        <Link href={`/dashboard?hole=${encodeURIComponent(h.code)}#strata`} className="font-semibold text-sky-300">
                          {h.code}
                        </Link>
                      </td>
                      <td className="text-muted">{b?.chainage ?? "—"}</td>
                      <td>
                        <HoleStatusBadge s={h.status} />
                      </td>
                      <td className="num">
                        {fmt(h.currentDepth)} / {fmt(h.designDepth)}
                      </td>
                      <td className="num">{fmt(h.pct)}%</td>
                      <td>{h.rigCode ?? "—"}</td>
                      <td>{h.lastDate ? formatDateVi(h.lastDate) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      {selected ? (
        <div id="strata">
          <Panel
            title={`Địa tầng & SPT — hố ${selected.code}`}
            right={
              <form className="flex items-center gap-2" action="/dashboard">
                <select name="hole" defaultValue={selected.code} className="input">
                  {snap.boreholes.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code}
                    </option>
                  ))}
                </select>
                <button className="btn">Xem</button>
                <Link className="text-xs text-sky-300" href={`/boreholes/${encodeURIComponent(selected.code)}`}>
                  Chi tiết hố →
                </Link>
              </form>
            }
          >
            <StrataTable snap={snap} code={selected.code} />
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
