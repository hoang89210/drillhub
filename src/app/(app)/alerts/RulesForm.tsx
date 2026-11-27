"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { RuleParamSpec } from "@/lib/alerts/rules";
import type { AlertKind, AlertRule } from "@/lib/domain/types";

type Meta = Record<AlertKind, { title: string; description: string; params: RuleParamSpec[] }>;

export default function RulesForm({ rules, meta, editable }: { rules: AlertRule[]; meta: Meta; editable: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState(rules);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (id: string, patch: Partial<AlertRule>) => setDraft((d) => d.map((r) => (r.id === id ? { ...r, ...patch, params: { ...r.params, ...(patch.params ?? {}) } } : r)));
  return (
    <div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Bật</th>
            <th>Luật</th>
            <th>Tham số</th>
            <th>Mức</th>
          </tr>
        </thead>
        <tbody>
          {draft.map((r) => (
            <tr key={r.id}>
              <td>
                <input type="checkbox" checked={r.enabled} disabled={!editable} onChange={(e) => set(r.id, { enabled: e.target.checked })} />
              </td>
              <td>
                <div className="font-semibold">{meta[r.kind].title}</div>
                <div className="max-w-md text-xs text-muted">{meta[r.kind].description}</div>
              </td>
              <td>
                <div className="flex flex-wrap gap-3">
                  {meta[r.kind].params.map((p) => (
                    <label key={p.key} className="text-xs text-muted">
                      {p.label}
                      <span className="ml-1 inline-flex items-center gap-1">
                        <input
                          className="input w-24"
                          type="number"
                          step={p.step}
                          min={p.min}
                          max={p.max}
                          disabled={!editable}
                          value={Number.isFinite(r.params[p.key]) ? r.params[p.key] : ""}
                          onChange={(e) => set(r.id, { params: { [p.key]: e.target.value === "" ? NaN : Number(e.target.value) } })}
                        />
                        {p.unit}
                      </span>
                    </label>
                  ))}
                  {meta[r.kind].params.length === 0 ? <span className="text-xs text-muted">Ranh giới dự án</span> : null}
                </div>
              </td>
              <td>
                <select className="input" value={r.severity} disabled={!editable} onChange={(e) => set(r.id, { severity: e.target.value as AlertRule["severity"] })}>
                  <option value="info">Lưu ý</option>
                  <option value="warning">Cảnh báo</option>
                  <option value="critical">Nghiêm trọng</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editable ? (
        <div className="mt-3 flex items-center gap-3">
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMsg(null);
              // send NaN as "" so the API rejects empty values with a clear 400
              const body = JSON.stringify({ rules: draft.map((r) => ({ ...r, params: Object.fromEntries(Object.entries(r.params).map(([k, v]) => [k, Number.isFinite(v) ? v : ""])) })) });
              const res = await fetch("/api/alerts/rules", { method: "PUT", headers: { "content-type": "application/json" }, body });
              const j = await res.json().catch(() => ({}));
              setBusy(false);
              setMsg(res.ok ? { ok: true, text: "Đã lưu. Lần đánh giá tiếp theo dùng ngưỡng mới." } : { ok: false, text: j.message ?? "Lưu thất bại." });
              if (res.ok) router.refresh();
            }}
          >
            Lưu cấu hình
          </button>
          {msg ? <span className={`text-sm ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
