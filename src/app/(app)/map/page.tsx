import Link from "next/link";
import AutoRefresh from "@/components/AutoRefresh";
import RigFocusList from "@/components/RigFocusList";
import SiteMapLazy from "@/components/SiteMapLazy";
import { Panel } from "@/components/ui";
import { getLiveSnapshot } from "@/lib/data";
import { buildMapData } from "@/lib/mapdata";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

export default async function MapPage() {
  const asOf = todayBangkok();
  const { repo, snap } = await getLiveSnapshot();
  await runAlerts(repo, snap, asOf);
  const data = buildMapData(snap, await repo.listAlertRules(), asOf);
  const outside = data.rigs.filter((r) => r.outside);
  const byStatus = (s: string) => data.rigs.filter((r) => r.status === s).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Bản đồ hiện trường</h1>
          <div className="text-xs text-muted">
            Ảnh vệ tinh · vị trí máy theo tín hiệu IoT mới nhất (vệt = 6 giờ gần nhất) · ranh giới dự án = geofence, ngưỡng cảnh báo {data.geofenceBufferM} m
            {data.geofenceEnabled ? "" : " (quy tắc đang tắt)"}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <AutoRefresh seconds={60} />
          <span className="badge bg-emerald-500/15 text-emerald-300">{byStatus("drilling")} đang khoan</span>
          <span className="badge bg-amber-500/15 text-amber-300">{byStatus("idle")} chờ</span>
          <span className="badge bg-slate-500/20 text-slate-300">{data.rigs.length - byStatus("drilling") - byStatus("idle")} khác</span>
          <span className={`badge ${outside.length ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>{outside.length} ngoài vùng</span>
        </div>
      </div>
      <div className="grid gap-3 xl:grid-cols-[1fr_380px]">
        <SiteMapLazy data={data} height="calc(100vh - 210px)" />
        <div className="space-y-3">
          <Panel title={`Máy khoan (${data.rigs.length})`} right={<Link href="/rigs" className="text-xs text-sky-300">Bảng máy →</Link>}>
            <RigFocusList rigs={data.rigs} bufferM={data.geofenceBufferM} />
            {snap.rigs.filter((r) => !data.rigs.some((m) => m.code === r.code)).length ? (
              <p className="mt-2 text-xs text-muted">
                Chưa có vị trí IoT:{" "}
                {snap.rigs
                  .filter((r) => !data.rigs.some((m) => m.code === r.code))
                  .map((r) => `${r.code} (${r.status === "maintenance" ? "bảo dưỡng" : r.status})`)
                  .join(", ")}
              </p>
            ) : null}
          </Panel>
          <Panel title="Hố khoan trên bản đồ">
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              {(["done", "in_progress", "not_started"] as const).map((s) => (
                <div key={s} className="rounded-md bg-panel2 py-2">
                  <div className="text-lg font-bold">{data.holes.filter((h) => h.status === s).length}</div>
                  <div className="text-muted">{s === "done" ? "Xong" : s === "in_progress" ? "Đang khoan" : "Chưa khoan"}</div>
                </div>
              ))}
            </div>
            {data.holesWithoutPosition.length ? (
              <p className="mt-2 text-xs text-amber-300">
                {data.holesWithoutPosition.length} hố chưa hiển thị (toạ độ VN2000 chưa chuyển đổi trong MVP): {data.holesWithoutPosition.join(", ")}
              </p>
            ) : null}
          </Panel>
        </div>
      </div>
    </div>
  );
}
