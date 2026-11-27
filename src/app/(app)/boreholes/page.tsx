import Link from "next/link";
import { HoleStatusBadge, Panel, fmt } from "@/components/ui";
import { getLiveSnapshot } from "@/lib/data";
import { holeDelays, holeProgress, qualityByHole } from "@/lib/metrics";
import { formatDateVi, todayBangkok } from "@/lib/util/dates";

export default async function BoreholesPage() {
  const asOf = todayBangkok();
  const { snap } = await getLiveSnapshot();
  const prog = new Map(holeProgress(snap.boreholes, snap.sessions, asOf).map((h) => [h.code, h]));
  const delay = new Map(holeDelays(snap, asOf).map((h) => [h.code, h]));
  const q = new Map(qualityByHole(snap).map((x) => [x.boreholeCode, x]));
  return (
    <Panel title={`Hố khoan (${snap.boreholes.length})`}>
      <div className="overflow-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Mã hố</th>
              <th>Khu vực</th>
              <th>Lý trình</th>
              <th>Toạ độ</th>
              <th className="num">Thiết kế (m)</th>
              <th className="num">Hiện tại (m)</th>
              <th>Trạng thái</th>
              <th>Kế hoạch</th>
              <th className="num">KH đến nay (m)</th>
              <th className="num">Chậm</th>
              <th className="num">Core TB</th>
              <th className="num">MNN (m)</th>
            </tr>
          </thead>
          <tbody>
            {snap.boreholes.map((b) => {
              const p = prog.get(b.code);
              const d = delay.get(b.code);
              return (
                <tr key={b.code}>
                  <td>
                    <Link href={`/boreholes/${encodeURIComponent(b.code)}`} className="font-semibold text-sky-300">
                      {b.code}
                    </Link>
                  </td>
                  <td>{b.siteCode ?? "—"}</td>
                  <td className="text-muted">{b.chainage ?? "—"}</td>
                  <td className="whitespace-nowrap text-muted">
                    {b.lat != null && b.lon != null ? `${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}` : `${b.crs}: ${b.x}, ${b.y} (chưa chuyển đổi)`}
                  </td>
                  <td className="num">{fmt(b.designDepth)}</td>
                  <td className="num">{fmt(p?.currentDepth)}</td>
                  <td>
                    <HoleStatusBadge s={p?.status ?? "not_started"} />
                  </td>
                  <td className="whitespace-nowrap text-muted">
                    {b.plannedStart ? formatDateVi(b.plannedStart) : "—"} → {b.plannedEnd ? formatDateVi(b.plannedEnd) : "—"}
                  </td>
                  <td className="num">{fmt(d?.plannedM)}</td>
                  <td className={`num ${d?.delayPct != null && d.delayPct > 20 && d.plannedM >= 5 ? "text-red-300" : ""}`}>{d?.delayPct != null ? `${fmt(d.delayPct)}%` : "—"}</td>
                  <td className="num">{q.get(b.code)?.avgRecovery != null ? `${fmt(q.get(b.code)?.avgRecovery)}%` : "—"}</td>
                  <td className="num">{fmt(b.groundwaterDepth)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
