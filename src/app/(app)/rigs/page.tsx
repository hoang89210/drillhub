import Link from "next/link";
import AutoRefresh from "@/components/AutoRefresh";
import { Panel, RIG_STATUS_LABEL, fmt } from "@/components/ui";
import { getLiveSnapshot } from "@/lib/data";
import { buildMapData } from "@/lib/mapdata";
import { rigProductivity } from "@/lib/metrics";
import { RIG_STATUS_COLOR, statusTimeline } from "@/lib/rigs";
import { runAlerts } from "@/lib/services";
import { addDays, todayBangkok } from "@/lib/util/dates";

export default async function RigsPage() {
  const asOf = todayBangkok();
  const now = new Date();
  const { repo, snap } = await getLiveSnapshot(now);
  await runAlerts(repo, snap, asOf, now);
  const rules = await repo.listAlertRules();
  const map = buildMapData(snap, rules, asOf, now);
  const all = rigProductivity(snap);
  const week = rigProductivity(snap, { from: addDays(asOf, -6), to: asOf });
  const events = (await repo.listAlertEvents(500)).filter((e) => e.status !== "resolved");
  const from = new Date(now.getTime() - 24 * 3600_000);
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-lg font-bold">Máy khoan ({snap.rigs.length})</h1>
          <div className="text-xs text-muted">Hiệu suất = giờ chạy / (giờ chạy + giờ dừng) theo ca khoan · trạng thái & vị trí theo IoT mới nhất · thanh = 24 giờ qua</div>
        </div>
        <AutoRefresh seconds={60} />
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {snap.rigs.map((r) => {
          const m = map.rigs.find((x) => x.code === r.code);
          const a = all.find((x) => x.rigCode === r.code);
          const w = week.find((x) => x.rigCode === r.code);
          const alerts = events.filter((e) => e.entity === `rig:${r.code}`);
          const segs = statusTimeline(snap.iot, r.code, from, now);
          return (
            <Link key={r.code} href={`/rigs/${encodeURIComponent(r.code)}`} className="card block p-4 transition hover:border-sky-500/60">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ background: RIG_STATUS_COLOR[r.status] }} />
                    <span className="text-base font-bold">{r.code}</span>
                    <span className="text-xs text-muted">{RIG_STATUS_LABEL[r.status] ?? r.status}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {r.rigType ?? "—"} · {r.supplier || "—"}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {m?.outside ? <span className="badge border border-red-500/40 bg-red-500/15 text-red-300">Ngoài vùng {fmt(m.distanceOutM, 0)} m</span> : m ? <span className="badge bg-emerald-500/15 text-emerald-300">Trong vùng</span> : <span className="badge bg-slate-500/20 text-slate-300">Chưa có vị trí</span>}
                  {alerts.length ? <span className="badge bg-amber-500/15 text-amber-300">{alerts.length} cảnh báo</span> : null}
                </div>
              </div>
              <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-900">
                {segs.map((s, i) => (
                  <div key={i} style={{ width: `${(s.minutes / 1440) * 100}%`, background: RIG_STATUS_COLOR[s.status] }} />
                ))}
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                <div>
                  <div className="text-sm font-bold tabular-nums">{fmt(w?.meters ?? 0)}</div>
                  <div className="text-[10px] text-muted">m (7 ngày)</div>
                </div>
                <div>
                  <div className="text-sm font-bold tabular-nums">{fmt(w?.utilizationPct ?? 0)}%</div>
                  <div className="text-[10px] text-muted">hiệu suất 7 ngày</div>
                </div>
                <div>
                  <div className="text-sm font-bold tabular-nums">{fmt(a?.metersPerRunHour ?? 0, 2)}</div>
                  <div className="text-[10px] text-muted">m/giờ chạy</div>
                </div>
                <div>
                  <div className="text-sm font-bold tabular-nums">{m?.minutesAgo == null ? "—" : m.minutesAgo < 60 ? `${m.minutesAgo}′` : `${Math.floor(m.minutesAgo / 60)} h`}</div>
                  <div className="text-[10px] text-muted">tín hiệu cuối</div>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted">{m?.hole ? `Hố gần nhất: ${m.hole}` : "Chưa có ca khoan"} · luỹ kế {fmt(a?.meters ?? 0)} m</div>
            </Link>
          );
        })}
      </div>
      {snap.rigs.length === 0 ? (
        <Panel title="Chưa có máy">
          <p className="text-sm text-muted">Nhập sheet Rigs trong file Excel để thêm máy.</p>
        </Panel>
      ) : null}
    </div>
  );
}
