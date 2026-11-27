import type { AlertEvent, DataSnapshot } from "@/lib/domain/types";
import { type DashboardKpis, dashboardKpis, downtimeByReason, holeProgress, rigProductivity } from "@/lib/metrics";
import { formatDateVi } from "@/lib/util/dates";
import { round } from "@/lib/util/random";

export interface DailyReport {
  date: string;
  project: { code: string; name: string; client: string; isDemo: boolean };
  kpis: DashboardKpis;
  sessions: {
    shift: string;
    boreholeCode: string;
    rigCode: string;
    fromDepth: number;
    toDepth: number;
    meters: number;
    runHours: number;
    downHours: number;
    downReason: string;
  }[];
  rigs: { rigCode: string; meters: number; runHours: number; downHours: number; utilizationPct: number }[];
  downtime: { reason: string; hours: number }[];
  holesInProgress: { code: string; currentDepth: number; designDepth: number; pct: number }[];
  holesCompletedToday: string[];
  alerts: { severity: string; message: string; status: "open" | "ack" }[];
}

export function buildDailyReport(snap: DataSnapshot, date: string, alerts: AlertEvent[]): DailyReport {
  const day = snap.sessions.filter((s) => s.date === date).sort((a, b) => a.rigCode.localeCompare(b.rigCode) || a.shift.localeCompare(b.shift));
  const before = holeProgress(snap.boreholes, snap.sessions.filter((s) => s.date < date));
  const after = holeProgress(snap.boreholes, snap.sessions, date);
  const doneBefore = new Set(before.filter((h) => h.status === "done").map((h) => h.code));
  return {
    date,
    project: { code: snap.project.code, name: snap.project.name, client: snap.project.client, isDemo: !!snap.project.isDemo },
    kpis: dashboardKpis(snap, date),
    sessions: day.map((s) => ({
      shift: s.shift === "day" ? "Ngày" : "Đêm",
      boreholeCode: s.boreholeCode,
      rigCode: s.rigCode,
      fromDepth: s.fromDepth,
      toDepth: s.toDepth,
      meters: round(s.toDepth - s.fromDepth, 2),
      runHours: s.runHours,
      downHours: s.downHours,
      downReason: s.downReason ?? "",
    })),
    rigs: rigProductivity(snap, { from: date, to: date })
      .filter((r) => r.meters > 0 || r.downHours > 0)
      .map((r) => ({ rigCode: r.rigCode, meters: r.meters, runHours: r.runHours, downHours: r.downHours, utilizationPct: r.utilizationPct })),
    downtime: downtimeByReason(snap.sessions, { from: date, to: date }),
    holesInProgress: after.filter((h) => h.status === "in_progress").map((h) => ({ code: h.code, currentDepth: h.currentDepth, designDepth: h.designDepth, pct: h.pct })),
    holesCompletedToday: after.filter((h) => h.status === "done" && !doneBefore.has(h.code)).map((h) => h.code),
    // Lead 12:07 #7: open AND acknowledged alerts, each marked with its status.
    alerts: alerts
      .filter((a) => a.status !== "resolved")
      .map((a) => ({ severity: a.severity, message: a.message, status: a.status === "ack" ? ("ack" as const) : ("open" as const) })),
  };
}

/** HTML-escape untrusted text (borehole codes, reasons, descriptions come from Excel). */
export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const fmt = (n: number | null | undefined, d = 1) => (n == null ? "—" : n.toLocaleString("vi-VN", { maximumFractionDigits: d }));

/** Email-safe HTML (inline styles, tables only). */
export function renderReportHtml(r: DailyReport, opts: { appUrl?: string } = {}): string {
  const k = r.kpis;
  const th = 'style="text-align:left;padding:6px 8px;background:#0f172a;color:#e2e8f0;font-size:12px;border:1px solid #1e293b"';
  const td = 'style="padding:6px 8px;border:1px solid #e2e8f0;font-size:13px"';
  const tdr = 'style="padding:6px 8px;border:1px solid #e2e8f0;font-size:13px;text-align:right"';
  const sevColor: Record<string, string> = { critical: "#dc2626", warning: "#d97706", info: "#2563eb" };
  const kpi = (label: string, value: string, sub = "") =>
    `<td style="padding:10px;border:1px solid #e2e8f0;width:25%;vertical-align:top"><div style="font-size:12px;color:#64748b">${esc(label)}</div><div style="font-size:20px;font-weight:700;color:#0f172a">${value}</div><div style="font-size:12px;color:#64748b">${sub}</div></td>`;
  const rows = (cells: string[]) => `<tr>${cells.join("")}</tr>`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo ngày ${esc(formatDateVi(r.date))}</title></head>
<body style="margin:0;padding:16px;background:#f1f5f9;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#0f172a">
<div style="max-width:820px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;border:1px solid #e2e8f0">
<div style="background:#0b1220;color:#fff;padding:16px 20px">
<div style="font-size:12px;color:#94a3b8">DrillHub · Báo cáo ngày</div>
<div style="font-size:18px;font-weight:700">${esc(r.project.name)}</div>
<div style="font-size:13px;color:#cbd5e1">Mã dự án ${esc(r.project.code)} · Ngày ${esc(formatDateVi(r.date))} · Gửi ${esc(r.project.client)}</div>
</div>
${r.project.isDemo ? '<div style="background:#fef3c7;color:#92400e;padding:8px 20px;font-size:13px;font-weight:600">⚠ DỮ LIỆU GIẢ LẬP — chỉ dùng để demo, không phải số liệu thực tế.</div>' : ""}
<div style="padding:16px 20px">
<table style="border-collapse:collapse;width:100%"><tr>
${kpi("Mét khoan trong ngày", `${fmt(k.todayMeters)} m`, `Giờ dừng ${fmt(k.todayDownHours)} h`)}
${kpi("Luỹ kế / kế hoạch", `${fmt(k.actualMeters, 0)} / ${fmt(k.plannedMeters, 0)} m`, `Tổng thiết kế ${fmt(k.designMeters, 0)} m`)}
${kpi("Tiến độ", k.delayPct > 0 ? `Chậm ${fmt(k.delayPct)}%` : `Vượt ${fmt(-k.delayPct)}%`, "so với kế hoạch")}
${kpi("Hố khoan", `${k.holes.done}/${k.holes.total} xong`, `${k.holes.inProgress} đang khoan · ${k.holes.notStarted} chưa`)}
</tr></table>

<h3 style="font-size:15px;margin:20px 0 8px">Cảnh báo chưa đóng (${r.alerts.length}: ${r.alerts.filter((a) => a.status === "open").length} mở, ${r.alerts.filter((a) => a.status === "ack").length} đã xác nhận)</h3>
${r.alerts.length ? `<ul style="margin:0;padding-left:18px">${r.alerts.map((a) => `<li style="margin:3px 0;font-size:13px"><b style="color:${sevColor[a.severity] ?? "#334155"}">[${esc(a.severity.toUpperCase())}]</b> ${esc(a.message)} <span style="color:#64748b;font-size:12px">(${a.status === "ack" ? "đã xác nhận" : "mở"})</span></li>`).join("")}</ul>` : '<p style="font-size:13px;color:#64748b">Không có cảnh báo.</p>'}

<h3 style="font-size:15px;margin:20px 0 8px">Năng suất theo máy</h3>
<table style="border-collapse:collapse;width:100%"><tr><th ${th}>Máy</th><th ${th}>Mét khoan</th><th ${th}>Giờ chạy</th><th ${th}>Giờ dừng</th><th ${th}>Hiệu suất</th></tr>
${r.rigs.map((x) => rows([`<td ${td}>${esc(x.rigCode)}</td>`, `<td ${tdr}>${fmt(x.meters)}</td>`, `<td ${tdr}>${fmt(x.runHours)}</td>`, `<td ${tdr}>${fmt(x.downHours)}</td>`, `<td ${tdr}>${fmt(x.utilizationPct)}%</td>`])).join("") || `<tr><td ${td} colspan="5">Không có ca khoan.</td></tr>`}
</table>

<h3 style="font-size:15px;margin:20px 0 8px">Chi tiết ca khoan</h3>
<table style="border-collapse:collapse;width:100%"><tr><th ${th}>Ca</th><th ${th}>Hố</th><th ${th}>Máy</th><th ${th}>Từ–đến (m)</th><th ${th}>Mét</th><th ${th}>Chạy/dừng (h)</th><th ${th}>Lý do dừng</th></tr>
${r.sessions.map((s) => rows([`<td ${td}>${esc(s.shift)}</td>`, `<td ${td}>${esc(s.boreholeCode)}</td>`, `<td ${td}>${esc(s.rigCode)}</td>`, `<td ${tdr}>${fmt(s.fromDepth)}–${fmt(s.toDepth)}</td>`, `<td ${tdr}>${fmt(s.meters)}</td>`, `<td ${tdr}>${fmt(s.runHours)} / ${fmt(s.downHours)}</td>`, `<td ${td}>${esc(s.downReason)}</td>`])).join("") || `<tr><td ${td} colspan="7">Không có ca khoan.</td></tr>`}
</table>

${r.downtime.length ? `<h3 style="font-size:15px;margin:20px 0 8px">Thời gian dừng theo lý do</h3><table style="border-collapse:collapse;width:100%">${r.downtime.map((d) => rows([`<td ${td}>${esc(d.reason)}</td>`, `<td ${tdr}>${fmt(d.hours)} h</td>`])).join("")}</table>` : ""}

<h3 style="font-size:15px;margin:20px 0 8px">Hố đang khoan</h3>
<table style="border-collapse:collapse;width:100%"><tr><th ${th}>Hố</th><th ${th}>Độ sâu hiện tại</th><th ${th}>Thiết kế</th><th ${th}>%</th></tr>
${r.holesInProgress.map((h) => rows([`<td ${td}>${esc(h.code)}</td>`, `<td ${tdr}>${fmt(h.currentDepth)} m</td>`, `<td ${tdr}>${fmt(h.designDepth)} m</td>`, `<td ${tdr}>${fmt(h.pct)}%</td>`])).join("") || `<tr><td ${td} colspan="4">—</td></tr>`}
</table>
${r.holesCompletedToday.length ? `<p style="font-size:13px">Hoàn thành trong ngày: <b>${r.holesCompletedToday.map(esc).join(", ")}</b></p>` : ""}
${opts.appUrl ? `<p style="font-size:13px;margin-top:20px"><a href="${esc(opts.appUrl)}/bao-cao?date=${esc(r.date)}" style="color:#2563eb">Xem báo cáo trên DrillHub</a></p>` : ""}
</div>
<div style="padding:10px 20px;background:#f8fafc;color:#94a3b8;font-size:11px">Email tự động từ DrillHub. Giờ theo Asia/Bangkok (UTC+7).</div>
</div></body></html>`;
}

/** Neutralise spreadsheet formula injection (=, +, -, @, tab, CR) and quote for CSV. */
export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function renderReportCsv(r: DailyReport): string {
  const head = ["Ngày", "Ca", "Mã hố", "Mã máy", "Từ (m)", "Đến (m)", "Mét khoan", "Giờ chạy", "Giờ dừng", "Lý do dừng"];
  const lines = [head.map(csvCell).join(",")];
  for (const s of r.sessions) {
    lines.push([r.date, s.shift, s.boreholeCode, s.rigCode, s.fromDepth, s.toDepth, s.meters, s.runHours, s.downHours, s.downReason].map(csvCell).join(","));
  }
  // BOM so Excel opens UTF-8 Vietnamese correctly
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
