import { Panel } from "@/components/ui";
import { can } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getRepository } from "@/lib/data";
import { emailConfig } from "@/lib/email/send";
import { formatDateTimeVi, formatDateVi, isIsoDate, todayBangkok } from "@/lib/util/dates";
import SendTestButton from "./SendTestButton";

const STATUS: Record<string, string> = { sent: "Đã gửi", failed: "Lỗi", dry_run: "Dry-run (chưa gửi thật)", pending: "Chờ" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date: d } = await searchParams;
  const date = d && isIsoDate(d) ? d : todayBangkok();
  const session = await currentSession();
  const repo = await getRepository();
  const history = await repo.listDailyReports(20);
  const cfg = emailConfig();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form className="flex items-center gap-2" action="/reports">
          <h1 className="mr-2 text-lg font-bold">Báo cáo ngày</h1>
          <input type="date" name="date" defaultValue={date} className="input" />
          <button className="btn">Xem</button>
        </form>
        <div className="flex items-center gap-2">
          <a className="btn" href={`/api/reports/daily?date=${date}&format=csv`}>
            Tải CSV
          </a>
          <a className="btn" href={`/api/reports/daily?date=${date}&format=html`} target="_blank" rel="noreferrer">
            Mở HTML email
          </a>
          {can(session?.role, "send_report") ? <SendTestButton date={date} /> : null}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title={`Xem trước email báo cáo ngày ${formatDateVi(date)}`} className="xl:col-span-2">
          <iframe title="Báo cáo ngày" src={`/api/reports/daily?date=${date}&format=html`} className="h-[900px] w-full rounded-md bg-white" sandbox="" />
        </Panel>
        <div className="space-y-4">
          <Panel title="Cấu hình gửi email">
            <dl className="space-y-1 text-sm">
              <div>
                <dt className="inline text-muted">Chế độ: </dt>
                <dd className="inline font-semibold">{cfg.mode === "dryrun" ? "Dry-run (không gửi thật)" : "Resend (gửi thật)"}</dd>
              </div>
              <div>
                <dt className="inline text-muted">Người gửi: </dt>
                <dd className="inline">{cfg.from}</dd>
              </div>
              <div>
                <dt className="inline text-muted">Người nhận: </dt>
                <dd className="inline">{cfg.recipients.join(", ")}</dd>
              </div>
              <div>
                <dt className="inline text-muted">Lịch tự động: </dt>
                <dd className="inline">18:00 hằng ngày (Asia/Bangkok)</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted">Gửi thật chỉ khi EMAIL_DRY_RUN=false và có RESEND_API_KEY (cần anh Hoàng duyệt).</p>
          </Panel>
          <Panel title="Lịch sử gửi">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Lúc</th>
                  <th>Ngày BC</th>
                  <th>Loại</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="whitespace-nowrap text-muted">{formatDateTimeVi(h.createdAt)}</td>
                    <td>{formatDateVi(h.date)}</td>
                    <td>{h.isTest ? "Gửi thử" : "Tự động"}</td>
                    <td title={h.error ?? ""}>{STATUS[h.status] ?? h.status}</td>
                  </tr>
                ))}
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-muted">
                      Chưa gửi lần nào.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>
        </div>
      </div>
    </div>
  );
}
