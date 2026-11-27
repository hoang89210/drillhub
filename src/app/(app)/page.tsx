import { Panel } from "@/components/ui";
import { getMonitorState } from "@/lib/monitor/server";

export const dynamic = "force-dynamic";

/** Home after login (M0): placeholder while the monitoring module is built (plan.md §6 M0/M1). */
export default async function Home() {
  const state = await getMonitorState();
  let db: { tone: string; text: string };
  if (state.mode === "memory") db = { tone: "text-muted", text: "Chưa nối cơ sở dữ liệu (chế độ bộ nhớ)." };
  else if ("dbError" in state) db = { tone: "text-amber-300", text: `Cơ sở dữ liệu chưa sẵn sàng (${state.dbError}).` };
  else if (!state.status.applied) db = { tone: "text-amber-300", text: `Chờ áp dụng migration ${state.status.migration} (schema monitor) — thiếu ${state.status.missingTables.length}/12 bảng.` };
  else db = { tone: "text-emerald-300", text: `Schema monitor sẵn sàng · ${state.status.instrumentTypes} loại thiết bị · ${state.status.projects} dự án.` };

  return (
    <div className="mx-auto max-w-2xl py-10">
      <h1 className="text-2xl font-bold text-sky-300">DrillHub Quan trắc — đang xây dựng</h1>
      <p className="mt-3 text-sm text-muted">
        Hệ thống đang chuyển sang quan trắc địa kỹ thuật (chu kỳ đo, ngưỡng 3 cấp, cảnh báo, báo cáo chu kỳ và báo cáo tháng). Module khoan đã được gỡ bỏ.
      </p>
      <Panel title="Trạng thái" className="mt-6">
        <ul className="space-y-1.5 text-sm">
          <li>Đăng nhập, phân quyền, giới hạn đăng nhập, đăng xuất: hoạt động.</li>
          <li className={db.tone}>{db.text}</li>
          <li className="text-muted">Tiếp theo (M1): nhập workbook 12 sheet, tính Δ, ngưỡng, dashboard, xuất báo cáo.</li>
        </ul>
      </Panel>
    </div>
  );
}
