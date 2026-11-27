"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Issue = { sheet: string; row: number; column?: string; severity: "error" | "warning"; message: string };
type Resp = {
  message?: string;
  error?: string;
  accepted?: boolean;
  dryRun?: boolean;
  imported?: boolean;
  fileErrors?: string[];
  rowsTotal?: number;
  rowsOk?: number;
  rowsError?: number;
  counts?: Record<string, number>;
  issues?: Issue[];
  totalIssues?: number;
  sheetsIgnored?: string[];
  newAlerts?: number;
  result?: Record<string, { inserted: number; updated: number }>;
};

const ENTITY: Record<string, string> = { rigs: "Máy", boreholes: "Hố", sessions: "Ca khoan", soil: "Địa tầng", soilLayers: "Địa tầng", spt: "SPT", sptTests: "SPT", core: "Core/RQD", coreRuns: "Core/RQD" };

export default function ImportForm() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [resp, setResp] = useState<{ status: number; body: Resp } | null>(null);

  async function send(dryRun: boolean) {
    if (!file) return;
    // Client-side guard (server re-checks): never upload a file over the 4 MB limit.
    if (file.size > 4 * 1024 * 1024) {
      setResp({ status: 413, body: { message: `File ${(file.size / 1048576).toFixed(1)} MB vượt giới hạn 4 MB — chưa tải lên.` } });
      return;
    }
    if (!/\.xlsx$/i.test(file.name)) {
      setResp({ status: 415, body: { message: "Chỉ nhận file .xlsx." } });
      return;
    }
    setBusy(true);
    setResp(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("dryRun", dryRun ? "1" : "0");
    try {
      const res = await fetch("/api/import", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({ message: res.status === 413 ? "File quá lớn (giới hạn 4 MB)." : `Lỗi máy chủ (HTTP ${res.status}).` }))) as Resp;
      setResp({ status: res.status, body });
      if (res.ok && body.imported) router.refresh();
    } catch {
      setResp({ status: 0, body: { message: "Không kết nối được máy chủ." } });
    } finally {
      setBusy(false);
    }
  }

  const b = resp?.body;
  const errors = b?.issues?.filter((i) => i.severity === "error") ?? [];
  const warnings = b?.issues?.filter((i) => i.severity === "warning") ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        <button className="btn" disabled={!file || busy} onClick={() => send(true)}>
          Kiểm tra trước (không ghi)
        </button>
        <button className="btn btn-primary" disabled={!file || busy} onClick={() => send(false)}>
          Nhập dữ liệu
        </button>
        {busy ? <span className="text-xs text-muted">Đang xử lý…</span> : null}
      </div>
      <p className="text-xs text-muted">Dòng hợp lệ được nhập, dòng lỗi bị bỏ qua và liệt kê bên dưới (theo số dòng Excel). File sai cấu trúc (thiếu sheet/cột bắt buộc) bị từ chối toàn bộ.</p>

      {resp ? (
        <div className="space-y-3">
          <div
            className={`rounded-md px-3 py-2 text-sm ${
              resp.status >= 400 || resp.status === 0 ? "bg-red-500/15 text-red-300" : errors.length ? "bg-amber-500/15 text-amber-200" : "bg-emerald-500/15 text-emerald-300"
            }`}
          >
            <b>{resp.status >= 400 || resp.status === 0 ? "Bị từ chối" : b?.imported ? "Đã nhập" : "Kiểm tra xong"}</b>
            {resp.status ? ` (HTTP ${resp.status})` : ""}: {b?.message}
            {b?.fileErrors?.length ? (
              <ul className="mt-1 list-disc pl-5">
                {b.fileErrors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            ) : null}
          </div>
          {b?.rowsTotal != null && b.accepted ? (
            <div className="flex flex-wrap gap-4 text-sm">
              <span>
                Tổng dòng: <b>{b.rowsTotal}</b>
              </span>
              <span className="text-emerald-300">
                Hợp lệ: <b>{b.rowsOk}</b>
              </span>
              <span className={b.rowsError ? "text-red-300" : ""}>
                Lỗi: <b>{b.rowsError}</b>
              </span>
              {b.counts
                ? Object.entries(b.counts)
                    .filter(([, n]) => n > 0)
                    .map(([k, n]) => (
                      <span key={k} className="text-muted">
                        {ENTITY[k] ?? k}: {n}
                      </span>
                    ))
                : null}
              {b.newAlerts ? <span className="text-amber-300">Cảnh báo mới: {b.newAlerts}</span> : null}
            </div>
          ) : null}
          {b?.result ? (
            <div className="text-xs text-muted">
              {Object.entries(b.result)
                .map(([k, v]) => `${ENTITY[k] ?? k}: +${v.inserted} mới, ${v.updated} cập nhật`)
                .join(" · ")}
            </div>
          ) : null}
          {b?.sheetsIgnored?.length ? <div className="text-xs text-muted">Sheet bỏ qua: {b.sheetsIgnored.join(", ")}</div> : null}
          {errors.length + warnings.length > 0 ? (
            <div className="max-h-[480px] overflow-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Mức</th>
                    <th>Sheet</th>
                    <th className="num">Dòng</th>
                    <th>Cột</th>
                    <th>Lý do</th>
                  </tr>
                </thead>
                <tbody>
                  {[...errors, ...warnings].map((i, k) => (
                    <tr key={k}>
                      <td>{i.severity === "error" ? <span className="badge bg-red-500/15 text-red-300">Lỗi</span> : <span className="badge bg-amber-500/15 text-amber-300">Lưu ý</span>}</td>
                      <td>{i.sheet}</td>
                      <td className="num">{i.row > 0 ? i.row : "—"}</td>
                      <td className="text-muted">{i.column ?? ""}</td>
                      <td>{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {b?.totalIssues && b.totalIssues > (b.issues?.length ?? 0) ? <div className="mt-1 text-xs text-muted">Chỉ hiển thị {b.issues?.length}/{b.totalIssues} dòng.</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
