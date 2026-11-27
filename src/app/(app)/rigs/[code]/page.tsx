import Link from "next/link";
import { notFound } from "next/navigation";
import AlertActions from "@/components/AlertActions";
import AutoRefresh from "@/components/AutoRefresh";
import Chart from "@/components/Chart";
import SiteMapLazy from "@/components/SiteMapLazy";
import StatusTimeline from "@/components/StatusTimeline";
import { Kpi, Panel, RIG_STATUS_LABEL, SeverityBadge, fmt } from "@/components/ui";
import { RULE_META } from "@/lib/alerts/rules";
import { can } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { buildMapData } from "@/lib/mapdata";
import { rigProductivity } from "@/lib/metrics";
import { RIG_STATUS_COLOR, statusTimeline } from "@/lib/rigs";
import { runAlerts } from "@/lib/services";
import { addDays, formatDateTimeVi, formatDateVi, todayBangkok } from "@/lib/util/dates";

const RANGES = [6, 24, 48] as const;

export default async function RigPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ h?: string }> }) {
  const code = decodeURIComponent((await params).code);
  const hParam = Number((await searchParams).h);
  const hours = (RANGES as readonly number[]).includes(hParam) ? hParam : 24;
  const asOf = todayBangkok();
  const now = new Date();
  const session = await currentSession();
  const { repo, snap } = await getLiveSnapshot(now);
  const rig = snap.rigs.find((r) => r.code === code);
  if (!rig) notFound();
  await runAlerts(repo, snap, asOf, now);
  const rules = await repo.listAlertRules();
  const map = buildMapData(snap, rules, asOf, now);
  const pos = map.rigs.find((r) => r.code === code);
  const from = new Date(now.getTime() - hours * 3600_000);
  const segs = statusTimeline(snap.iot, code, from, now);
  const readings = snap.iot.filter((r) => r.rigCode === code && Date.parse(r.ts) >= from.getTime()).sort((a, b) => a.ts.localeCompare(b.ts));
  const all = rigProductivity(snap).find((r) => r.rigCode === code);
  const week = rigProductivity(snap, { from: addDays(asOf, -6), to: asOf }).find((r) => r.rigCode === code);
  const alerts = (await repo.listAlertEvents(500)).filter((e) => e.entity === `rig:${code}`);
  const activeAlerts = alerts.filter((e) => e.status !== "resolved");
  const sessions = snap.sessions.filter((s) => s.rigCode === code).sort((a, b) => b.date.localeCompare(a.date) || b.shift.localeCompare(a.shift));
  const canAct = can(session?.role, "resolve_alert");

  // 14-day daily metres + run/down hours
  const days = Array.from({ length: 14 }, (_, i) => addDays(asOf, i - 13));
  const perDay = days.map((d) => {
    const ss = sessions.filter((s) => s.date === d);
    return { d, m: ss.reduce((a, s) => a + s.toDepth - s.fromDepth, 0), run: ss.reduce((a, s) => a + s.runHours, 0), down: ss.reduce((a, s) => a + s.downHours, 0) };
  });
  const axis = { axisLine: { lineStyle: { color: "#334155" } }, splitLine: { lineStyle: { color: "#1e293b" } } };
  const t = (r: { ts: string }) => r.ts;
  const iotOpt = {
    tooltip: { trigger: "axis" },
    legend: { data: ["Độ sâu (m)", "ROP (m/h)"], textStyle: { color: "#94a3b8" }, top: 0, left: "center" },
    grid: { left: 50, right: 50, top: 40, bottom: 50 },
    dataZoom: [{ type: "inside" }, { type: "slider", height: 18, bottom: 8 }],
    xAxis: { type: "time", ...axis },
    yAxis: [
      { type: "value", name: "Độ sâu m", inverse: true, ...axis },
      { type: "value", name: "ROP m/h", ...axis, splitLine: { show: false } },
    ],
    series: [
      { name: "Độ sâu (m)", type: "line", step: "end", showSymbol: false, data: readings.filter((r) => r.depth != null).map((r) => [t(r), r.depth]), color: "#38bdf8", areaStyle: { opacity: 0.08 } },
      { name: "ROP (m/h)", type: "line", yAxisIndex: 1, showSymbol: false, smooth: true, data: readings.filter((r) => r.rop != null).map((r) => [t(r), r.rop]), color: "#fbbf24" },
    ],
  };
  const mechOpt = {
    tooltip: { trigger: "axis" },
    legend: { data: ["Mô-men (kNm)", "Áp lực (bar)", "Vòng quay (rpm)"], textStyle: { color: "#94a3b8" }, top: 0, left: "center" },
    grid: { left: 50, right: 50, top: 40, bottom: 30 },
    xAxis: { type: "time", ...axis },
    yAxis: [
      { type: "value", name: "kNm · bar", ...axis },
      { type: "value", name: "rpm", ...axis, splitLine: { show: false } },
    ],
    series: [
      { name: "Mô-men (kNm)", type: "line", showSymbol: false, data: readings.filter((r) => r.torque != null).map((r) => [t(r), r.torque]), color: "#a78bfa" },
      { name: "Áp lực (bar)", type: "line", showSymbol: false, data: readings.filter((r) => r.pressure != null).map((r) => [t(r), r.pressure]), color: "#34d399" },
      { name: "Vòng quay (rpm)", type: "line", yAxisIndex: 1, showSymbol: false, data: readings.filter((r) => r.rpm != null).map((r) => [t(r), r.rpm]), color: "#f472b6" },
    ],
  };
  const dayOpt = {
    tooltip: { trigger: "axis" },
    legend: { data: ["Mét khoan", "Giờ chạy", "Giờ dừng"], textStyle: { color: "#94a3b8" }, top: 0, left: "center" },
    grid: { left: 45, right: 45, top: 40, bottom: 30 },
    xAxis: { type: "category", data: days.map((d) => formatDateVi(d).slice(0, 5)), ...axis },
    yAxis: [
      { type: "value", name: "m", ...axis },
      { type: "value", name: "giờ", ...axis, splitLine: { show: false } },
    ],
    series: [
      { name: "Mét khoan", type: "bar", data: perDay.map((p) => +p.m.toFixed(1)), color: "#38bdf8" },
      { name: "Giờ chạy", type: "bar", stack: "h", yAxisIndex: 1, data: perDay.map((p) => +p.run.toFixed(1)), color: "#22c55e88" },
      { name: "Giờ dừng", type: "bar", stack: "h", yAxisIndex: 1, data: perDay.map((p) => +p.down.toFixed(1)), color: "#ef444488" },
    ],
  };
  const mapData = { ...map, rigs: map.rigs.filter((r) => r.code === code) };
  const last = readings[readings.length - 1];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/rigs" className="text-xs text-sky-300">
            ← Máy khoan
          </Link>
          <h1 className="text-lg font-bold">Máy {rig.code}</h1>
          <span className="badge" style={{ background: `${RIG_STATUS_COLOR[rig.status]}26`, color: RIG_STATUS_COLOR[rig.status] }}>
            {RIG_STATUS_LABEL[rig.status] ?? rig.status}
          </span>
          {pos?.outside ? <span className="badge border border-red-500/40 bg-red-500/15 text-red-300">Ngoài vùng dự án {fmt(pos.distanceOutM, 0)} m</span> : null}
          <span className="text-xs text-muted">
            {rig.rigType ?? "—"} · {rig.supplier || "—"} · IoT: {rig.iotDeviceId ?? "chưa gán"}
          </span>
        </div>
        <AutoRefresh seconds={60} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Mét 7 ngày" value={`${fmt(week?.meters ?? 0)} m`} sub={`Luỹ kế ${fmt(all?.meters ?? 0)} m`} />
        <Kpi label="Hiệu suất 7 ngày" value={`${fmt(week?.utilizationPct ?? 0)}%`} sub={`${fmt(week?.runHours ?? 0)} h chạy / ${fmt(week?.downHours ?? 0)} h dừng`} bar={(week?.utilizationPct ?? 0) / 100} />
        <Kpi label="Năng suất" value={`${fmt(all?.metersPerRunHour ?? 0, 2)} m/h`} sub={`${fmt(all?.metersPerDay ?? 0)} m/ngày làm việc`} />
        <Kpi label="Độ sâu (IoT)" value={last?.depth != null ? `${fmt(last.depth)} m` : "—"} sub={pos?.hole ? `Hố ${pos.hole}` : undefined} />
        <Kpi label="ROP hiện tại" value={last?.rop != null ? `${fmt(last.rop, 2)} m/h` : "—"} />
        <Kpi
          label="Tín hiệu cuối"
          value={pos?.minutesAgo == null ? "—" : pos.minutesAgo < 60 ? `${pos.minutesAgo} phút` : `${Math.floor(pos.minutesAgo / 60)} giờ`}
          sub={pos?.lastSeenAt ? formatDateTimeVi(pos.lastSeenAt) : "chưa có IoT"}
          tone={pos?.minutesAgo != null && pos.minutesAgo > 15 && rig.status === "drilling" ? "warn" : undefined}
        />
      </div>

      <Panel
        title={`Timeline trạng thái (${hours} giờ qua, theo IoT)`}
        right={
          <div className="flex gap-1 text-xs">
            {RANGES.map((h) => (
              <Link key={h} href={`/rigs/${encodeURIComponent(code)}?h=${h}`} className={`rounded px-2 py-1 ${h === hours ? "bg-sky-600 text-white" : "text-muted hover:text-fg"}`}>
                {h} h
              </Link>
            ))}
          </div>
        }
      >
        <StatusTimeline segments={segs} from={from} to={now} />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Độ sâu & ROP theo thời gian (IoT)" className="xl:col-span-2">
          {readings.length ? <Chart option={iotOpt} height={320} /> : <div className="py-10 text-center text-sm text-muted">Không có dữ liệu IoT trong {hours} giờ qua.</div>}
        </Panel>
        <Panel title="Vị trí" right={<Link href="/map" className="text-xs text-sky-300">Bản đồ →</Link>}>
          {pos ? <SiteMapLazy data={mapData} height={320} compact /> : <div className="py-10 text-center text-sm text-muted">Chưa có vị trí IoT.</div>}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Thông số cơ học (IoT)">{readings.length ? <Chart option={mechOpt} height={260} /> : <div className="py-10 text-center text-sm text-muted">Không có dữ liệu.</div>}</Panel>
        <Panel title="Mét khoan & giờ chạy/dừng theo ngày (14 ngày, theo ca khoan)">
          <Chart option={dayOpt} height={260} />
        </Panel>
      </div>

      <Panel title={`Cảnh báo của máy (${activeAlerts.length} chưa đóng)`} right={<Link href="/alerts" className="text-xs text-sky-300">Tất cả cảnh báo →</Link>}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Mức</th>
              <th>Luật</th>
              <th>Nội dung</th>
              <th>Phát sinh</th>
              <th>Trạng thái</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {alerts.slice(0, 20).map((e) => (
              <tr key={e.id} className={e.status === "resolved" ? "opacity-60" : ""}>
                <td>
                  <SeverityBadge s={e.severity} />
                </td>
                <td className="whitespace-nowrap">{RULE_META[e.kind]?.title ?? e.kind}</td>
                <td>{e.message}</td>
                <td className="whitespace-nowrap text-muted">{formatDateTimeVi(e.createdAt)}</td>
                <td className="whitespace-nowrap text-xs">{e.status === "open" ? <span className="text-red-300">Mở</span> : e.status === "ack" ? `Đã xác nhận${e.ackBy ? ` · ${e.ackBy}` : ""}` : `Đã đóng${e.resolvedBy ? ` · ${e.resolvedBy}` : ""}`}</td>
                <td>{canAct && e.status !== "resolved" ? <AlertActions id={e.id} status={e.status} /> : null}</td>
              </tr>
            ))}
            {alerts.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-muted">
                  Không có cảnh báo.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>

      <Panel title={`Ca khoan gần đây (${sessions.length})`}>
        <div className="max-h-[360px] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Ca</th>
                <th>Hố</th>
                <th className="num">Từ–đến (m)</th>
                <th className="num">Mét</th>
                <th className="num">Chạy / dừng (h)</th>
                <th>Lý do dừng</th>
              </tr>
            </thead>
            <tbody>
              {sessions.slice(0, 60).map((s) => (
                <tr key={s.id}>
                  <td>{formatDateVi(s.date)}</td>
                  <td>{s.shift === "day" ? "1" : "2"}</td>
                  <td>
                    <Link href={`/boreholes/${encodeURIComponent(s.boreholeCode)}`} className="text-sky-300">
                      {s.boreholeCode}
                    </Link>
                  </td>
                  <td className="num">
                    {fmt(s.fromDepth)} – {fmt(s.toDepth)}
                  </td>
                  <td className="num">{fmt(s.toDepth - s.fromDepth)}</td>
                  <td className="num">
                    {fmt(s.runHours)} / {fmt(s.downHours)}
                  </td>
                  <td className="text-muted">{s.downReason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
