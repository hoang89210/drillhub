"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ImportMapping, ImportMappingProfile, ImportSheetKey } from "@/lib/domain/types";

const MAX_BYTES = 4 * 1024 * 1024;

type SysSheet = { key: ImportSheetKey; name: string; required: boolean; columns: { key: string; header: string; label: string; required: boolean; type: string }[] };
type Inspected = { sheets: { name: string; hidden: boolean; headerRow: number; headers: string[]; sample: string[][]; dataRows: number }[]; suggested: ImportMapping; system: SysSheet[] };
type Issue = { sheet: string; row: number; column?: string; severity: string; message: string };
type CheckResult = {
  accepted?: boolean;
  imported?: boolean;
  dryRun?: boolean;
  fileErrors?: string[];
  issues?: Issue[];
  totalIssues?: number;
  rowsTotal?: number;
  rowsOk?: number;
  rowsError?: number;
  counts?: Record<string, number>;
  message?: string;
  fileStored?: boolean;
  newAlerts?: number;
  error?: string;
};

const COUNT_LABEL: Record<string, string> = { rigs: "Máy", boreholes: "Hố khoan", sessions: "Ca khoan", soil: "Lớp đất", spt: "SPT", core: "Core" };

export default function ExcelImportWizard({ profiles, migration0005 }: { profiles: ImportMappingProfile[]; migration0005: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<Inspected | null>(null);
  const [mapping, setMapping] = useState<Required<ImportMapping>>({ sheets: {}, columns: {} });
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [done, setDone] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");

  const reset = () => {
    setInfo(null);
    setCheck(null);
    setDone(null);
    setErr(null);
  };

  const onFile = async (f: File | null) => {
    reset();
    setFile(f);
    if (!f) return;
    if (f.size > MAX_BYTES) return setErr(`File ${(f.size / 1048576).toFixed(1)} MB vượt giới hạn 4 MB.`);
    if (!/\.xlsx$/i.test(f.name)) return setErr("Chỉ nhận file .xlsx (Excel 2007+).");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", f);
    const res = await fetch("/api/admin/import/inspect", { method: "POST", body: fd });
    const json = await res.json().catch(() => ({ message: `Lỗi ${res.status}` }));
    setBusy(false);
    if (!res.ok) return setErr(json.message ?? `Lỗi ${res.status}`);
    setInfo(json);
    setMapping({ sheets: { ...(json.suggested.sheets ?? {}) }, columns: structuredClone(json.suggested.columns ?? {}) });
  };

  const applyProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    setMapping({ sheets: { ...(p.mapping.sheets ?? {}) }, columns: structuredClone(p.mapping.columns ?? {}) });
    setProfileName(p.name);
    setCheck(null);
  };

  const saveProfile = async () => {
    if (!profileName.trim()) return setErr("Nhập tên mẫu ánh xạ trước khi lưu.");
    setBusy(true);
    const res = await fetch("/api/admin/import/profiles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: profileName, mapping }) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(json.message ?? `Lỗi ${res.status}`);
    setErr(null);
    router.refresh();
  };

  const submit = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("dryRun", dryRun ? "1" : "0");
    fd.append("mapping", JSON.stringify(mapping));
    const res = await fetch("/api/import", { method: "POST", body: fd });
    const json: CheckResult = await res.json().catch(() => ({ message: res.status === 413 ? "File quá lớn (giới hạn 4 MB)." : `Lỗi ${res.status}` }));
    setBusy(false);
    if (dryRun) setCheck(json);
    else {
      setDone(json);
      router.refresh();
    }
    if (!res.ok && res.status !== 422) setErr(json.message ?? `Lỗi ${res.status}`);
  };

  const sheetFor = (k: ImportSheetKey) => info?.sheets.find((s) => s.name === mapping.sheets[k]);
  const dupIssues = (check?.issues ?? []).filter((i) => /trùng/i.test(i.message));
  const canImport = !!check && check.accepted && (check.rowsOk ?? 0) > 0 && !done;

  return (
    <div className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Nhập Excel có ánh xạ cột</h2>
        <a className="btn" href="/api/samples/template">
          Tải file mẫu (.xlsx)
        </a>
      </div>
      <ol className="flex flex-wrap gap-2 text-xs">
        {["1. Chọn file", "2. Ánh xạ sheet & cột", "3. Kiểm tra (xem trước + lỗi từng dòng)", "4. Xác nhận nhập"].map((s, i) => {
          const step = done ? 4 : check ? 3 : info ? 2 : 1;
          return (
            <li key={s} className={`rounded-full px-3 py-1 ${i + 1 === step ? "bg-sky-600 text-white" : i + 1 < step ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-muted"}`}>
              {s}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="text-sm" onChange={(e) => onFile(e.target.files?.[0] ?? null)} data-testid="excel-file" />
        <span className="text-xs text-muted">Tối đa 4 MB · chỉ .xlsx · file gốc được lưu để tải lại từ lịch sử{migration0005 ? "" : " (sau khi áp dụng migration 0005)"}.</span>
      </div>
      {err ? <div className="rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-300">{err}</div> : null}
      {busy ? <div className="text-xs text-muted">Đang xử lý…</div> : null}

      {info ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label>
              <span className="text-muted">Dùng mẫu ánh xạ đã lưu</span>
              <select className="input mt-1 block" defaultValue="" onChange={(e) => applyProfile(e.target.value)}>
                <option value="">— chọn —</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-muted">Lưu ánh xạ hiện tại thành mẫu</span>
              <input className="input mt-1 block" placeholder="vd: Nhà thầu A — nhật ký khoan" value={profileName} maxLength={100} onChange={(e) => setProfileName(e.target.value)} />
            </label>
            <button type="button" className="btn" disabled={busy || !migration0005} onClick={saveProfile}>
              Lưu mẫu
            </button>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {info.system.map((sys) => {
              const src = sheetFor(sys.key);
              return (
                <div key={sys.key} className="rounded-lg border border-line p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold">
                      {sys.name} {sys.required ? <span className="text-xs text-red-300">(bắt buộc)</span> : <span className="text-xs text-muted">(tuỳ chọn)</span>}
                    </div>
                    <select
                      className="input text-xs"
                      value={mapping.sheets[sys.key] ?? ""}
                      onChange={(e) => {
                        setMapping({ ...mapping, sheets: { ...mapping.sheets, [sys.key]: e.target.value || undefined } });
                        setCheck(null);
                      }}
                    >
                      <option value="">— không dùng —</option>
                      {info.sheets
                        .filter((s) => !s.hidden)
                        .map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name} ({s.dataRows} dòng)
                          </option>
                        ))}
                    </select>
                  </div>
                  {src ? (
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th>Cột hệ thống</th>
                          <th>Cột trong file</th>
                          <th>Ví dụ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sys.columns
                          .filter((c) => c.key !== "legacySpt")
                          .map((c) => {
                            const chosen = mapping.columns[sys.key]?.[c.key] ?? "";
                            const idx = src.headers.indexOf(chosen);
                            return (
                              <tr key={c.key}>
                                <td>
                                  <code>{c.header}</code>
                                  {c.required ? <span className="text-red-300">*</span> : null}
                                  <div className="text-[11px] text-muted">{c.label}</div>
                                </td>
                                <td>
                                  <select
                                    className={`input w-full text-xs ${c.required && !chosen ? "border-red-500/60" : ""}`}
                                    value={chosen}
                                    onChange={(e) => {
                                      const cols = { ...(mapping.columns[sys.key] ?? {}) };
                                      if (e.target.value) cols[c.key] = e.target.value;
                                      else delete cols[c.key];
                                      setMapping({ ...mapping, columns: { ...mapping.columns, [sys.key]: cols } });
                                      setCheck(null);
                                    }}
                                  >
                                    <option value="">— không có —</option>
                                    {src.headers.map((h) => (
                                      <option key={h} value={h}>
                                        {h}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="max-w-[140px] truncate text-xs text-muted">{idx >= 0 ? src.sample.map((r) => r[idx]).filter(Boolean).slice(0, 2).join(" · ") : ""}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-xs text-muted">{sys.required ? "Chưa chọn sheet — file sẽ bị từ chối." : "Không nhập sheet này."}</div>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => submit(true)} data-testid="excel-validate">
            Kiểm tra dữ liệu (chưa ghi)
          </button>
        </div>
      ) : null}

      {check ? (
        <div className="space-y-3 rounded-lg border border-line p-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className={check.accepted ? "font-semibold text-emerald-300" : "font-semibold text-red-300"}>{check.accepted ? "Cấu trúc hợp lệ" : "File bị từ chối"}</span>
            <span className="text-muted">
              Tổng {check.rowsTotal ?? 0} dòng · <b className="text-emerald-300">{check.rowsOk ?? 0} OK</b> · <b className={check.rowsError ? "text-red-300" : ""}>{check.rowsError ?? 0} lỗi</b>
              {dupIssues.length ? ` · ${dupIssues.length} dòng trùng khoá` : ""}
            </span>
          </div>
          {check.counts ? (
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(check.counts)
                .filter(([, n]) => n > 0)
                .map(([k, n]) => (
                  <span key={k} className="badge bg-sky-500/15 text-sky-300">
                    {COUNT_LABEL[k] ?? k}: {n}
                  </span>
                ))}
            </div>
          ) : null}
          {check.fileErrors?.length ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-red-300">
              {check.fileErrors.slice(0, 20).map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          ) : null}
          {check.issues?.length ? (
            <div className="max-h-[320px] overflow-auto">
              <table className="tbl" data-testid="excel-issues">
                <thead>
                  <tr>
                    <th>Sheet</th>
                    <th className="num">Dòng</th>
                    <th>Cột</th>
                    <th>Mức</th>
                    <th>Lý do</th>
                  </tr>
                </thead>
                <tbody>
                  {check.issues.map((i, n) => (
                    <tr key={n}>
                      <td>{i.sheet}</td>
                      <td className="num">{i.row}</td>
                      <td>{i.column ?? ""}</td>
                      <td className={i.severity === "error" ? "text-red-300" : "text-amber-300"}>{i.severity === "error" ? "Lỗi" : "Cảnh báo"}</td>
                      <td>{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(check.totalIssues ?? 0) > check.issues.length ? <div className="mt-1 text-xs text-muted">Chỉ hiện {check.issues.length}/{check.totalIssues} vấn đề.</div> : null}
            </div>
          ) : check.accepted ? (
            <div className="text-sm text-emerald-300">Không có lỗi dòng nào.</div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary" disabled={busy || !canImport} onClick={() => submit(false)} data-testid="excel-confirm">
              Xác nhận nhập {check.rowsOk ?? 0} dòng hợp lệ
            </button>
            {!check.accepted ? <span className="text-xs text-red-300">Sửa file hoặc ánh xạ rồi kiểm tra lại.</span> : (check.rowsError ?? 0) > 0 ? <span className="text-xs text-amber-300">Dòng lỗi sẽ không được nhập.</span> : null}
          </div>
        </div>
      ) : null}

      {done ? (
        <div className={`rounded-md px-3 py-2 text-sm ${done.imported ? "bg-emerald-500/10 text-emerald-200" : "bg-amber-500/10 text-amber-200"}`} data-testid="excel-done">
          {done.message ?? (done.imported ? "Đã nhập." : "Không nhập.")}
          {done.imported ? ` ${done.rowsOk} dòng OK, ${done.rowsError} lỗi; ${done.newAlerts ?? 0} cảnh báo mới. File gốc ${done.fileStored ? "đã lưu (tải lại ở lịch sử bên dưới)" : "chưa lưu (thiếu migration 0005)"}.` : ""}
        </div>
      ) : null}
    </div>
  );
}
