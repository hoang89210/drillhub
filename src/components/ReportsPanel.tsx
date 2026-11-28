"use client";

import { useCallback, useEffect, useState } from "react";

interface Report {
  id: string; kind: string; filename: string; size_bytes: number;
  issued_at: string; status: string; sha256: string;
}

export default function ReportsPanel({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState("monthly");

  const reload = useCallback(async () => {
    if (!projectId) return;
    const r = await fetch(`/api/monitor/reports?projectId=${projectId}`);
    const d = await r.json().catch(() => ({}));
    setReports(d.reports ?? []);
  }, [projectId]);

  useEffect(() => {
    if (!projectId) {
      queueMicrotask(() => setReports([]));
      return;
    }
    let cancelled = false;
    fetch(`/api/monitor/reports?projectId=${projectId}`)
      .then((r) => r.json())
      .then((d) => { if (!cancelled) setReports(d.reports ?? []); })
      .catch(() => { if (!cancelled) setReports([]); });
    return () => { cancelled = true; };
  }, [projectId]);

  const issue = async () => {
    const r = await fetch("/api/monitor/reports", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId, kind }),
    });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok
      ? `Đã phát hành ${d.filename} · ${d.sizeBytes} byte · chế độ email: ${d.mode}`
      : (d.message ?? "Không phát hành được."));
    if (r.ok) void reload();
  };

  const send = async (id: string) => {
    const r = await fetch(`/api/monitor/reports/${id}/send`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId }),
    });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok
      ? `Gửi xong: ${d.sent} thành công, ${d.failed} lỗi (chế độ ${d.mode}). ${d.status?.join(", ") ?? ""}`
      : (d.message ?? "Không gửi được."));
  };

  return (
    <section className="rounded border border-line bg-panel p-4">
      <h2 className="mb-3 text-lg font-semibold">Báo cáo đã phát hành</h2>
      {canManage && (
        <div className="mb-3 flex items-end gap-3">
          <label className="text-xs text-muted">Loại
            <select className="input ml-2 w-40" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="monthly">Báo cáo tháng</option>
              <option value="cycle">Báo cáo chu kỳ</option>
            </select>
          </label>
          <button className="btn btn-primary" onClick={() => void issue()}>Phát hành PDF</button>
        </div>
      )}
      <ul className="space-y-2">
        {reports.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 border-t border-line py-2 text-sm">
            <span className="font-mono text-xs text-muted">{r.issued_at.slice(0, 16)}</span>
            <b>{r.filename}</b>
            <span className="text-xs text-muted">{r.kind} · {r.size_bytes} byte · {r.sha256.slice(0, 10)}…</span>
            <a className="btn" href={`/api/monitor/reports/${r.id}`}>Tải</a>
            {canManage && <button className="btn" onClick={() => void send(r.id)}>Gửi các bên</button>}
          </li>
        ))}
        {reports.length === 0 && <li className="text-sm text-muted">Chưa có báo cáo đã phát hành.</li>}
      </ul>
      {message && <p className="mt-3 text-sm">{message}</p>}
    </section>
  );
}
