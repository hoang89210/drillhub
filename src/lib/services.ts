import "server-only";
import { evaluateAlerts } from "@/lib/alerts/engine";
import type { DrillRepository } from "@/lib/data/repository";
import type { AlertEvent, DailyReportRecord, DataSnapshot } from "@/lib/domain/types";
import { emailConfig, sendEmail } from "@/lib/email/send";
import { buildDailyReport, renderReportCsv, renderReportHtml } from "@/lib/report/daily";
import { formatDateVi, todayBangkok } from "@/lib/util/dates";
import { newId } from "@/lib/util/id";

/**
 * Evaluate rules, persist new events (one OPEN event per dedupe key), and auto-resolve open
 * events whose condition has cleared — so the same key fires again after a resolve
 * (DECISIONS: partial unique index WHERE status='open'). Only persists for today's date.
 */
export async function runAlerts(repo: DrillRepository, snap: DataSnapshot, asOf: string, now = new Date(), persist = true) {
  const rules = await repo.listAlertRules();
  const current = evaluateAlerts(snap, rules, { asOf, now });
  if (!persist) return { current, inserted: [] as AlertEvent[], resolved: 0 };
  const enabled = rules.filter((r) => r.enabled).map((r) => r.id);
  const disabled = rules.filter((r) => !r.enabled).map((r) => r.id);
  const resolved =
    (await repo.autoResolve(enabled, new Set(current.map((e) => e.dedupeKey)), now.toISOString())) +
    // Disabling a rule closes its open/ack alerts (QA PR2 bug 4); re-enabling lets them fire again.
    (disabled.length ? await repo.autoResolve(disabled, new Set(), now.toISOString(), "rule_disabled") : 0);
  const inserted = await repo.addAlertEvents(current);
  return { current, inserted, resolved };
}

/** Alerts for the daily report: today => persisted open + ack events (with status); past dates => re-evaluated. */
export async function reportAlerts(repo: DrillRepository, snap: DataSnapshot, date: string): Promise<AlertEvent[]> {
  const today = date === todayBangkok();
  const { current } = await runAlerts(repo, snap, date, new Date(), today);
  if (!today) return current;
  return (await repo.listAlertEvents(500)).filter((e) => e.status !== "resolved");
}

export function appUrl(): string | undefined {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return undefined;
}

export async function sendDailyReport(opts: {
  repo: DrillRepository;
  snap: DataSnapshot;
  date: string;
  isTest: boolean;
  recipients?: string[];
}): Promise<DailyReportRecord> {
  const alerts = await reportAlerts(opts.repo, opts.snap, opts.date);
  const report = buildDailyReport(opts.snap, opts.date, alerts);
  const html = renderReportHtml(report, { appUrl: appUrl() });
  const csv = renderReportCsv(report);
  const cfg = emailConfig();
  const to = opts.recipients?.length ? opts.recipients : cfg.recipients;
  const subject = `${opts.isTest ? "[GỬI THỬ] " : ""}${report.project.isDemo ? "[GIẢ LẬP] " : ""}Báo cáo khoan ngày ${formatDateVi(opts.date)} – ${report.project.code}`;
  const outcome = await sendEmail({
    to,
    subject,
    html,
    attachments: [{ filename: `bao-cao-khoan-${opts.date}.csv`, content: Buffer.from(csv, "utf8").toString("base64") }],
  });
  const rec: DailyReportRecord = {
    id: newId(),
    date: opts.date,
    createdAt: new Date().toISOString(),
    recipients: to,
    provider: outcome.provider,
    status: outcome.status,
    isTest: opts.isTest,
    error: outcome.error,
    providerMessageId: outcome.providerMessageId,
    html,
  };
  await opts.repo.addDailyReport(rec);
  return rec;
}
