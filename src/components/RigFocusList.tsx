"use client";

import Link from "next/link";
import type { MapRig } from "@/lib/mapdata";

const COLOR: Record<string, string> = { drilling: "#22c55e", idle: "#f59e0b", moving: "#38bdf8", down: "#ef4444", offline: "#94a3b8", maintenance: "#a78bfa" };
const LABEL: Record<string, string> = { drilling: "Đang khoan", idle: "Chờ", moving: "Di chuyển", down: "Hỏng", offline: "Mất kết nối", maintenance: "Bảo dưỡng" };

export default function RigFocusList({ rigs, bufferM }: { rigs: MapRig[]; bufferM: number }) {
  return (
    <ul className="divide-y divide-line">
      {rigs.map((r) => (
        <li key={r.code} className="flex items-center gap-3 py-2.5">
          <button
            type="button"
            className="flex flex-1 items-center gap-3 text-left"
            onClick={() => window.dispatchEvent(new CustomEvent("drillhub:focus", { detail: { lon: r.lon, lat: r.lat } }))}
            title="Phóng tới máy trên bản đồ"
          >
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: COLOR[r.status] ?? "#94a3b8" }} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <b className="text-sm">{r.code}</b>
                <span className="text-xs text-muted">{LABEL[r.status] ?? r.status}</span>
              </span>
              <span className="block truncate text-[11px] text-muted">
                {r.hole ? `Hố ${r.hole}` : "—"} · {r.minutesAgo == null ? "chưa có tín hiệu" : r.minutesAgo < 60 ? `${r.minutesAgo} phút trước` : `${Math.floor(r.minutesAgo / 60)} giờ trước`}
              </span>
            </span>
            {r.outside ? (
              <span className="badge border border-red-500/40 bg-red-500/15 text-red-300" title={`Ngưỡng ${bufferM} m`}>
                Ngoài vùng {r.distanceOutM.toLocaleString("vi-VN")} m
              </span>
            ) : r.distanceOutM > 0 ? (
              <span className="badge bg-amber-500/15 text-amber-300">Sát ranh {r.distanceOutM} m</span>
            ) : (
              <span className="badge bg-emerald-500/15 text-emerald-300">Trong vùng</span>
            )}
          </button>
          <Link href={`/rigs/${encodeURIComponent(r.code)}`} className="text-xs text-sky-300">
            Chi tiết
          </Link>
        </li>
      ))}
      {rigs.length === 0 ? <li className="py-2 text-sm text-muted">Chưa có máy nào có vị trí (IoT).</li> : null}
    </ul>
  );
}
