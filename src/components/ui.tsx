import type { ReactNode } from "react";

export function Kpi({ label, value, sub, tone, bar, marker }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "warn" | "bad"; bar?: number; marker?: number }) {
  const color = tone === "bad" ? "text-red-400" : tone === "warn" ? "text-amber-300" : tone === "ok" ? "text-emerald-300" : "text-fg";
  const accent = tone === "bad" ? "before:bg-red-500" : tone === "warn" ? "before:bg-amber-400" : tone === "ok" ? "before:bg-emerald-400" : "before:bg-sky-500/60";
  const pct = (x: number) => `${Math.max(0, Math.min(100, x * 100))}%`;
  return (
    <div className={`card relative overflow-hidden p-4 before:absolute before:inset-y-0 before:left-0 before:w-1 ${accent}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${color}`}>{value}</div>
      {bar != null ? (
        <div className="relative mt-2 h-1.5 rounded-full bg-slate-700/60">
          <div className="h-full rounded-full bg-sky-400" style={{ width: pct(bar) }} />
          {marker != null ? <div className="absolute -top-1 h-3.5 w-0.5 bg-slate-200" style={{ left: pct(marker) }} title="Kế hoạch đến hôm nay" /> : null}
        </div>
      ) : null}
      {sub ? <div className="mt-1 text-xs text-muted">{sub}</div> : null}
    </div>
  );
}

export function Panel({ title, children, right, className = "" }: { title: string; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function fmt(n: number | null | undefined, digits = 1): string {
  if (n == null || Number.isNaN(n)) return "—";
  return n.toLocaleString("vi-VN", { maximumFractionDigits: digits });
}
