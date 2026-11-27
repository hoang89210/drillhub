import { Panel, SeverityBadge } from "@/components/ui";
import { RULE_META } from "@/lib/alerts/rules";
import { can } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { runAlerts } from "@/lib/services";
import { formatDateTimeVi, todayBangkok } from "@/lib/util/dates";
import AlertActions from "@/components/AlertActions";
import RulesForm from "./RulesForm";

export default async function AlertsPage() {
  const session = await currentSession();
  const { repo, snap } = await getLiveSnapshot();
  await runAlerts(repo, snap, todayBangkok());
  const events = await repo.listAlertEvents(500);
  const SEV: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  const open = events
    .filter((e) => e.status !== "resolved")
    .sort((a, b) => (a.status === b.status ? 0 : a.status === "open" ? -1 : 1) || (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9) || b.createdAt.localeCompare(a.createdAt));
  const resolved = events.filter((e) => e.status === "resolved").slice(0, 50);
  const rules = await repo.listAlertRules();
  const canResolve = can(session?.role, "resolve_alert");
  return (
    <div className="space-y-4">
      <Panel title={`Cảnh báo chưa đóng (${open.filter((e) => e.status === "open").length} mở · ${open.filter((e) => e.status === "ack").length} đã xác nhận)`} right={<span className="text-xs text-muted">Đánh giá lại mỗi lần mở trang, sau mỗi lần nhập Excel / IoT, và qua /api/cron/evaluate</span>}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Mức</th>
              <th>Luật</th>
              <th>Nội dung</th>
              <th>Đối tượng</th>
              <th>Phát sinh</th>
              <th>Trạng thái</th>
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
                <td className="text-muted">
                  {e.entity.startsWith("rig:") ? (
                    <a className="text-sky-300" href={`/rigs/${encodeURIComponent(e.entity.slice(4))}`}>{e.entity.slice(4)}</a>
                  ) : e.entity.startsWith("hole:") ? (
                    <a className="text-sky-300" href={`/boreholes/${encodeURIComponent(e.entity.slice(5))}`}>{e.entity.slice(5)}</a>
                  ) : (
                    e.entity
                  )}
                </td>
                <td className="whitespace-nowrap text-muted">{formatDateTimeVi(e.createdAt)}</td>
                <td className="whitespace-nowrap">
                  {e.status === "ack" ? (
                    <span className="badge bg-slate-500/20 text-slate-300" title={`${e.ackBy ?? ""} ${e.ackAt ? formatDateTimeVi(e.ackAt) : ""}`}>
                      Đã xác nhận{e.ackBy ? ` · ${e.ackBy}` : ""}
                    </span>
                  ) : (
                    <span className="badge bg-red-500/15 text-red-300">Mở</span>
                  )}
                </td>
                <td>{canResolve ? <AlertActions id={e.id} status={e.status} /> : null}</td>
              </tr>
            ))}
            {open.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-muted">
                  Không có cảnh báo chưa đóng.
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
                <td className="text-muted">{e.resolvedBy === "auto" ? "tự động (hết vi phạm)" : e.resolvedBy === "rule_disabled" ? "tự động (luật bị tắt)" : e.resolvedBy}</td>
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
