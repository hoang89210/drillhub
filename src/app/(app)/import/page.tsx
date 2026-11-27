import { Panel } from "@/components/ui";
import { can } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getRepository } from "@/lib/data";
import { SHEETS } from "@/lib/ingest/template";
import { formatDateTimeVi } from "@/lib/util/dates";
import ImportForm from "./ImportForm";

export default async function ImportPage() {
  const session = await currentSession();
  const allowed = can(session?.role, "import");
  const repo = await getRepository();
  const batches = await repo.listImportBatches(20);
  return (
    <div className="space-y-4">
      <Panel title="Nhập dữ liệu từ Excel (.xlsx)" right={<a className="btn" href="/api/samples/template">Tải file mẫu</a>}>
        {allowed ? (
          <ImportForm />
        ) : (
          <div className="rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-300">Tài khoản xem (viewer) không có quyền nhập dữ liệu.</div>
        )}
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Cấu trúc file mẫu">
          <p className="mb-2 text-xs text-muted">
            1 file, nhiều sheet. Bắt buộc: Boreholes, DrillSessions. Dòng tiêu đề được nhận diện không phân biệt hoa/thường, dấu, khoảng trắng (cũng nhận tiêu đề tiếng Việt). Giới hạn 4 MB. Nhập lại = cập nhật theo khoá (không tạo trùng).
          </p>
          <div className="space-y-2 text-xs">
            {SHEETS.filter((s) => s.key !== "core").map((s) => (
              <div key={s.key}>
                <b className="text-fg">{s.name}</b>
                {s.required ? <span className="ml-1 text-red-300">(bắt buộc)</span> : null}:{" "}
                <span className="text-muted">
                  {s.columns
                    .filter((c) => c.key !== "legacySpt")
                    .map((c) => (c.required ? `${c.header}*` : c.header))
                    .join(", ")}
                </span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Lịch sử nhập">
          <table className="tbl">
            <thead>
              <tr>
                <th>Lúc</th>
                <th>File</th>
                <th>Người nhập</th>
                <th className="num">Dòng OK / lỗi</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="whitespace-nowrap text-muted">{formatDateTimeVi(b.createdAt)}</td>
                  <td className="max-w-[240px] truncate" title={b.filename}>
                    {b.filename}
                  </td>
                  <td className="text-muted">{b.uploadedBy}</td>
                  <td className="num">
                    {b.rowsOk} / <span className={b.rowsError ? "text-red-300" : ""}>{b.rowsError}</span>
                  </td>
                </tr>
              ))}
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-muted">
                    Chưa có lần nhập nào (từ khi máy chủ khởi động).
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}
