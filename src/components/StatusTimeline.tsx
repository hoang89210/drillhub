import { RIG_STATUS_COLOR, TIMELINE_LABEL, type TimelineSegment, timelineShare } from "@/lib/rigs";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });

/** Horizontal status timeline (server-rendered HTML; hover shows the span). */
export default function StatusTimeline({ segments, from, to }: { segments: TimelineSegment[]; from: Date; to: Date }) {
  const total = to.getTime() - from.getTime();
  const share = timelineShare(segments);
  const ticks = 6;
  return (
    <div>
      <div className="flex h-9 w-full overflow-hidden rounded-md border border-line bg-slate-900">
        {segments.map((s, i) => (
          <div
            key={i}
            title={`${TIMELINE_LABEL[s.status] ?? s.status}: ${hhmm(s.from)} – ${hhmm(s.to)} (${s.minutes} phút)`}
            style={{ width: `${((Date.parse(s.to) - Date.parse(s.from)) / total) * 100}%`, background: RIG_STATUS_COLOR[s.status] ?? "#334155" }}
            className={s.status === "no_data" ? "bg-[repeating-linear-gradient(45deg,#1e293b,#1e293b_4px,#0f172a_4px,#0f172a_8px)]" : ""}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted">
        {Array.from({ length: ticks + 1 }, (_, i) => (
          <span key={i}>{hhmm(new Date(from.getTime() + (total * i) / ticks).toISOString())}</span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {Object.entries(share)
          .sort((a, b) => b[1] - a[1])
          .map(([k, m]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: RIG_STATUS_COLOR[k] ?? "#334155" }} />
              {TIMELINE_LABEL[k] ?? k}: <b>{m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} ph` : `${m} ph`}</b>
              <span className="text-muted">({Math.round((m / (total / 60_000)) * 100)}%)</span>
            </span>
          ))}
      </div>
    </div>
  );
}
