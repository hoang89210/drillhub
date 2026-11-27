import Link from "next/link";
import { notFound } from "next/navigation";
import StrataTable from "@/components/StrataTable";
import { HoleStatusBadge, Kpi, Panel, fmt } from "@/components/ui";
import { getLiveSnapshot } from "@/lib/data";
import { holeDelays, holeProgress } from "@/lib/metrics";
import { formatDateVi, todayBangkok } from "@/lib/util/dates";

export default async function BoreholePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = decodeURIComponent(raw);
  const asOf = todayBangkok();
  const { snap } = await getLiveSnapshot();
  const b = snap.boreholes.find((x) => x.code === code);
  if (!b) notFound();
  const p = holeProgress([b], snap.sessions, asOf)[0];
  const d = holeDelays({ ...snap, boreholes: [b] }, asOf)[0];
  const sessions = snap.sessions.filter((s) => s.boreholeCode === code).sort((a, c) => a.date.localeCompare(c.date) || a.shift.localeCompare(c.shift));
  const cores = snap.coreRuns.filter((c) => c.boreholeCode === code).sort((a, c) => a.fromDepth - c.fromDepth);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link href="/boreholes" className="text-xs text-sky-300">
          ← Hố khoan
        </Link>
        <h1 className="text-lg font-bold">Hố {b.code}</h1>
        <HoleStatusBadge s={p.status} />
        <span className="text-xs text-muted">{b.chainage}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Độ sâu hiện tại" value={`${fmt(p.currentDepth)} m`} sub={`Thiết kế ${fmt(b.designDepth)} m`} />
        <Kpi label="Hoàn thành" value={`${fmt(p.pct)}%`} />
        <Kpi label="Kế hoạch đến nay" value={`${fmt(d.plannedM)} m`} sub={d.delayPct != null ? `Chậm ${fmt(d.delayPct)}%` : "—"} tone={d.delayPct != null && d.delayPct > 20 && d.plannedM >= 5 ? "bad" : undefined} />
        <Kpi label="Mực nước ngầm" value={b.groundwaterDepth != null ? `${fmt(b.groundwaterDepth)} m` : "—"} />
        <Kpi label="Toạ độ" value={<span className="text-sm">{b.lat != null ? `${b.lat.toFixed(5)}, ${b.lon?.toFixed(5)}` : `${b.crs} ${b.x}, ${b.y}`}</span>} sub={b.crs} />
      </div>
      <Panel title="Địa tầng & SPT">
        <StrataTable snap={snap} code={code} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Ca khoan (${sessions.length})`}>
          <div className="max-h-[420px] overflow-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Ca</th>
                  <th>Máy</th>
                  <th className="num">Từ–đến (m)</th>
                  <th className="num">Chạy / dừng (h)</th>
                  <th>Lý do dừng</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{formatDateVi(s.date)}</td>
                    <td>{s.shift === "day" ? "1" : "2"}</td>
                    <td>{s.rigCode}</td>
                    <td className="num">
                      {fmt(s.fromDepth)} – {fmt(s.toDepth)}
                    </td>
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
        <Panel title={`Lấy mẫu lõi: core recovery / RQD (${cores.length})`}>
          <table className="tbl">
            <thead>
              <tr>
                <th className="num">Từ–đến (m)</th>
                <th className="num">Core recovery</th>
                <th className="num">RQD</th>
              </tr>
            </thead>
            <tbody>
              {cores.map((c) => (
                <tr key={c.id}>
                  <td className="num">
                    {fmt(c.fromDepth)} – {fmt(c.toDepth)}
                  </td>
                  <td className={`num ${c.recoveryPct < 85 ? "text-amber-300" : ""}`}>{fmt(c.recoveryPct)}%</td>
                  <td className="num">{c.rqd != null ? `${fmt(c.rqd)}%` : "—"}</td>
                </tr>
              ))}
              {cores.length === 0 ? (
                <tr>
                  <td colSpan={3} className="text-muted">
                    Không có lấy mẫu lõi (đất rời / chưa tới tầng đá).
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}
