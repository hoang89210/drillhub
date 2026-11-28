import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { QueryResultRow } from "pg";
import { getPool } from "@/lib/data";
import { getMonitorSummary } from "@/lib/monitor/summary";
import { sendEmail, emailConfig } from "@/lib/email/send";
import { buildReportData, type ReportData } from "./data";
import { renderReportPdf } from "./pdf";

interface ProjectRow extends QueryResultRow {
  id: string; code: string; name: string; client_name: string | null;
  owner_name: string | null; location: string | null;
}
interface PartyRow extends QueryResultRow {
  role: string; name: string; rep_name: string | null; rep_title: string | null; sign_order: number;
}
interface MemberRow extends QueryResultRow { user_email: string; role: string }

export interface IssuedReport {
  id: string;
  filename: string;
  sizeBytes: number;
  sha256: string;
  recipients: string[];
  mode: "dryrun" | "resend";
}

/** Assemble report data from the same source as the dashboard + signed parties. */
export async function buildReportDataForProject(projectId: string): Promise<ReportData> {
  const [summary, projectQ, partiesQ] = await Promise.all([
    getMonitorSummary(projectId),
    getPool().query<ProjectRow>("select id,code,name,client_name,owner_name,location from monitor.project where id=$1", [projectId]),
    getPool().query<PartyRow>(
      "select role,name,rep_name,rep_title,sign_order from monitor.project_party where project_id=$1 order by sign_order",
      [projectId],
    ),
  ]);
  const p = projectQ.rows[0];
  return buildReportData({
    summary,
    project: p ? {
      code: p.code, name: p.name, client: p.client_name ?? undefined,
      owner: p.owner_name ?? undefined, location: p.location ?? undefined,
    } : undefined,
    parties: partiesQ.rows.map((x) => ({
      role: x.role, name: x.name, repName: x.rep_name ?? undefined,
      repTitle: x.rep_title ?? undefined, signOrder: x.sign_order,
    })),
    period: { to: summary.latestCycle },
  });
}

/** Issue an immutable report: render PDF, store bytes, mark previous versions superseded. */
export async function issueReport(
  projectId: string,
  kind: "cycle" | "monthly",
  actor: string,
  periodFrom?: string,
  periodTo?: string,
): Promise<IssuedReport> {
  const data = await buildReportDataForProject(projectId);
  const pdf = await renderReportPdf(data);
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  const id = randomUUID();
  const filename = `bao-cao-${kind}-${new Date().toISOString().slice(0, 10)}.pdf`;
  const pool = getPool();
  await pool.query(
    `update monitor.report_export set status='superseded'
     where project_id=$1 and kind=$2 and status='issued'`, [projectId, kind],
  );
  await pool.query(
    `insert into monitor.report_export
      (id,project_id,kind,period_from,period_to,format,filename,size_bytes,sha256,content,status,signers,issued_at,created_by)
     values ($1,$2,$3,$4,$5,'pdf',$6,$7,$8,$9,'issued',$10,now(),$11)`,
    [id, projectId, kind, periodFrom ?? null, periodTo ?? data.period.to ?? null,
      filename, pdf.byteLength, sha256, pdf, JSON.stringify(data.parties), actor],
  );
  await pool.query(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'issue','report_export',$2,null,$3,now())`,
    [actor, id, JSON.stringify({ kind, sha256, sizeBytes: pdf.byteLength })],
  );
  return { id, filename, sizeBytes: pdf.byteLength, sha256, recipients: [], mode: emailConfig().mode };
}

/** Send an issued report by email. Dry-run by default; never sends when EMAIL_DRY_RUN=true. */
export async function sendIssuedReport(
  projectId: string,
  reportId: string,
  actor: string,
  extraRecipients: string[] = [],
): Promise<{ sent: number; failed: number; status: string[]; mode: string }> {
  const pool = getPool();
  const [reportQ, memberQ] = await Promise.all([
    pool.query<QueryResultRow & { filename: string; content: Buffer | null; sha256: string }>(
      "select filename,content,sha256 from monitor.report_export where id=$1 and project_id=$2 and status='issued'",
      [reportId, projectId],
    ),
    pool.query<MemberRow>(
      `select user_email,role from monitor.project_member
       where project_id=$1 and role in ('pm_supervision','contractor','owner')`, [projectId],
    ),
  ]);
  const report = reportQ.rows[0];
  if (!report) throw new Error("Báo cáo đã phát hành không tồn tại.");
  const recipients = [...new Set([
    ...memberQ.rows.map((m) => m.user_email),
    ...extraRecipients.filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)),
  ])];
  const cfg = emailConfig();
  const statuses: string[] = [];
  let sent = 0, failed = 0;
  for (const to of recipients) {
    const outcome = await sendEmail({
      to: [to],
      subject: `Báo cáo quan trắc ${report.filename}`,
      html: `<p>Báo cáo quan trắc đã được phát hành. Mã băm: <code>${report.sha256}</code></p>`,
      attachments: [{
        filename: report.filename,
        content: (report.content ?? Buffer.alloc(0)).toString("base64"),
      }],
    });
    statuses.push(`${to}:${outcome.status}`);
    if (outcome.status === "failed") failed += 1; else sent += 1;
    await pool.query(
      `insert into monitor.notification_log (alert_id,channel,recipient,status,detail,sent_at,created_at)
       values (null,'email',$1,$2,$3,now(),now())`,
      [to, outcome.status, JSON.stringify({
        reportId, outcome, mode: cfg.mode, subject: `Báo cáo quan trắc ${report.filename}`,
      })],
    );
  }
  await pool.query(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'send_report','report_export',$2,null,$3,now())`,
    [actor, reportId, JSON.stringify({ recipients, sent, failed, mode: cfg.mode })],
  );
  return { sent, failed, status: statuses, mode: cfg.mode };
}
