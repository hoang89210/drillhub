"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

interface Project { id: string; code: string; name: string; client_name: string | null; owner_name: string | null; location: string | null }

export default function ProjectsPanel() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [form, setForm] = useState({ code: "", name: "", clientName: "", ownerName: "", location: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const reload = () => fetch("/api/monitor/projects")
    .then((r) => r.json())
    .then((d) => setProjects(d.projects ?? []))
    .catch(() => setMessage("Không tải được dự án."));

  useEffect(() => { void reload(); }, []);

  const create = async () => {
    setBusy(true); setMessage("");
    const res = await fetch("/api/monitor/projects", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      setForm({ code: "", name: "", clientName: "", ownerName: "", location: "" });
      setMessage(`Đã tạo ${data.code}.`);
      void reload();
    } else setMessage(data.message ?? "Không tạo được dự án.");
  };

  const open = (id: string) => {
    localStorage.setItem("drillhub-project", id);
    router.push(`/dashboard?projectId=${id}`);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded border border-line bg-panel p-4 md:grid-cols-3">
        {([["code", "Mã dự án"], ["name", "Tên dự án"], ["clientName", "Nhà thầu quan trắc"],
          ["ownerName", "Chủ đầu tư"], ["location", "Địa điểm"]] as const).map(([key, label]) => (
          <label key={key} className="text-xs text-muted">{label}
            <input className="input mt-1 w-full" value={form[key]}
              onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))} />
          </label>
        ))}
        <div className="flex items-end">
          <button className="btn btn-primary" disabled={busy || !form.code || !form.name} onClick={create}>
            {busy ? "Đang tạo…" : "Tạo dự án"}
          </button>
        </div>
        {message && <p className="text-sm md:col-span-3">{message}</p>}
      </div>

      <div className="overflow-x-auto rounded border border-line bg-panel">
        <table className="w-full text-sm">
          <thead className="text-muted"><tr><th className="p-2 text-left">Mã</th><th>Tên</th><th>Chủ đầu tư</th><th></th></tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className="border-t border-line">
                <td className="p-2"><b>{p.code}</b></td><td>{p.name}</td><td>{p.owner_name ?? "—"}</td>
                <td className="p-2 flex gap-2">
                  <button className="btn" onClick={() => open(p.id)}>Dashboard</button>
                  <Link className="btn" href={`/entry?projectId=${p.id}`}>Nhập liệu</Link>
                </td>
              </tr>
            ))}
            {projects.length === 0 && <tr><td colSpan={4} className="p-3 text-muted">Chưa có dự án.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
