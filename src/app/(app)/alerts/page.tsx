import { Panel, SeverityBadge } from "@/components/ui";
import { RULE_META } from "@/lib/alerts/rules";
import { can } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { runAlerts } from "@/lib/services";
import { formatDateTimeVi, todayBangkok } from "@/lib/util/dates";
import ResolveButton from "./ResolveButton";
import RulesForm from "./RulesForm";

export default async function AlertsPage() {
  const session = await currentSession();
  const { repo, snap } = await getLiveSnapshot();
  await runAlerts(repo, snap, todayBangkok());
  const events = await repo.listAlertEvents(500);
  const open = events.filter((e) => e.status === "open");
  const resolved = events.filter((e) => e.status === "resolved").slice(0, 50);
  const rules = await repo.listAlertRules();
  const canResolve = can(session?.role, "resolve_alert");
  return (
    <div className="space-y-4">
      <Panel title={`Cảnh báo đang mở (${open.length})`} right={<span className="text-xs text-muted">Đánh giá lại mỗi lần mở trang, sau mỗi lần nhập Excel / IoT, và qua /api/cron/evaluate</span>}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Mức</th>
              <th>Luật</th>
              <th>Nội dung</th>
              <th>Đối tượng</th>
              <th>Phát sinh</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {open.map((e) => (
              <tr key={e.id}>
                <td>
                  <SeverityBadge s={e.severity} />
                </td>
                <td className="whitespace-nowrap">{RULE_META[e.kind]?.title ?? e.kind}</td>
                <td>{e.message}</td>
                <td className="text-muted">{e.entity}</td>
                <td className="whitespace-nowrap text-muted">{formatDateTimeVi(e.createdAt)}</td>
                <td>{canResolve ? <ResolveButton id={e.id} /> : null}</td>
              </tr>
            ))}
            {open.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-muted">
                  Không có cảnh báo đang mở.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>

      <Panel title={`Cấu hình luật cảnh báo (${rules.length})`} right={can(session?.role, "configure") ? null : <span className="text-xs text-muted">Chỉ quản trị (admin) được sửa</span>}>
        <RulesForm rules={rules} meta={RULE_META} editable={can(session?.role, "configure")} />
      </Panel>

      <Panel title="Đã đóng gần đây">
        <table className="tbl">
          <thead>
            <tr>
              <th>Mức</th>
              <th>Nội dung</th>
              <th>Phát sinh</th>
              <th>Đóng lúc</th>
              <th>Bởi</th>
            </tr>
          </thead>
          <tbody>
            {resolved.map((e) => (
              <tr key={e.id}>
                <td>
                  <SeverityBadge s={e.severity} />
                </td>
                <td>{e.message}</td>
                <td className="whitespace-nowrap text-muted">{formatDateTimeVi(e.createdAt)}</td>
                <td className="whitespace-nowrap text-muted">{e.resolvedAt ? formatDateTimeVi(e.resolvedAt) : ""}</td>
                <td className="text-muted">{e.resolvedBy === "auto" ? "tự động (hết vi phạm)" : e.resolvedBy}</td>
              </tr>
            ))}
            {resolved.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-muted">
                  Chưa có.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
