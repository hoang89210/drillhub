import { Panel } from "@/components/ui";

/** Home after login (M0): placeholder while the monitoring module is designed (plan.md §6 M0/M1). */
export default function Home() {
  return (
    <div className="mx-auto max-w-2xl py-10">
      <h1 className="text-2xl font-bold text-sky-300">DrillHub Quan trắc — đang xây dựng</h1>
      <p className="mt-3 text-sm text-muted">
        Hệ thống đang chuyển sang quan trắc địa kỹ thuật (chu kỳ đo, ngưỡng 3 cấp, cảnh báo, báo cáo chu kỳ và báo cáo tháng). Module khoan đã được gỡ bỏ.
      </p>
      <Panel title="Trạng thái" className="mt-6">
        <ul className="space-y-1.5 text-sm">
          <li>Đăng nhập, phân quyền, giới hạn đăng nhập, đăng xuất: hoạt động.</li>
          <li className="text-muted">Tiếp theo (M1): nhập workbook 12 sheet, tính Δ, ngưỡng, dashboard, xuất báo cáo.</li>
        </ul>
      </Panel>
    </div>
  );
}
