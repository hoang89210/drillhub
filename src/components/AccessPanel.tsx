"use client";

import { useEffect, useState } from "react";

interface Project { id: string; code: string; name: string }
interface Member { id: string; user_email: string; role: string }

export default function AccessPanel() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [newUser, setNewUser] = useState({ email: "", password: "", displayName: "", role: "viewer" });
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/monitor/projects")
      .then((r) => r.json())
      .then((d) => { setProjects(d.projects ?? []); if (d.projects?.[0]) setProjectId(d.projects[0].id); })
      .catch(() => setMessage("Không tải được dự án."));
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    fetch(`/api/monitor/members?projectId=${projectId}`)
      .then((r) => r.json())
      .then((d) => { if (!cancelled) setMembers(d.members ?? []); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId]);

  const grant = async () => {
    const r = await fetch("/api/monitor/members", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId, email, role }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      setEmail("");
      const list = await fetch(`/api/monitor/members?projectId=${projectId}`).then((x) => x.json());
      setMembers(list.members ?? []);
      setMessage(`Đã cấp ${role} cho ${d.email}.`);
    } else setMessage(d.message ?? "Không cấp được quyền.");
  };

  const createUser = async () => {
    const r = await fetch("/api/monitor/users", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(newUser),
    });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok ? `Đã tạo tài khoản ${d.email}.` : (d.message ?? "Không tạo được tài khoản."));
    if (r.ok) setNewUser({ email: "", password: "", displayName: "", role: "viewer" });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded border border-line bg-panel p-4">
        <h2 className="mb-3 text-lg font-semibold">Cấp quyền dự án</h2>
        <div className="space-y-3 text-xs text-muted">
          <label className="block">Dự án
            <select className="input mt-1 w-full" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">— chọn —</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </select>
          </label>
          <label className="block">Email tài khoản
            <input className="input mt-1 w-full" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tvgs@congty.vn" />
          </label>
          <label className="block">Vai trò dự án
            <select className="input mt-1 w-full" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="viewer">Chỉ xem</option>
              <option value="pm_supervision">TVGS</option>
              <option value="contractor">Nhà thầu thi công</option>
              <option value="monitoring">Nhà thầu quan trắc</option>
            </select>
          </label>
          <button className="btn btn-primary" disabled={!projectId || !email} onClick={() => void grant()}>Cấp quyền</button>
        </div>
        <ul className="mt-3 text-xs">
          {members.map((m) => <li key={m.id} className="border-t border-line py-2">{m.user_email} — {m.role}</li>)}
          {members.length === 0 && <li className="text-muted">Chưa có thành viên.</li>}
        </ul>
      </section>

      <section className="rounded border border-line bg-panel p-4">
        <h2 className="mb-3 text-lg font-semibold">Tạo tài khoản thật</h2>
        <div className="space-y-3 text-xs text-muted">
          {([["email", "Email"], ["password", "Mật khẩu (≥8)"], ["displayName", "Tên hiển thị"]] as const).map(([key, label]) => (
            <label key={key} className="block">{label}
              <input className="input mt-1 w-full" type={key === "password" ? "password" : "text"}
                value={newUser[key]} onChange={(e) => setNewUser((p) => ({ ...p, [key]: e.target.value }))} />
            </label>
          ))}
          <label className="block">Vai trò hệ thống
            <select className="input mt-1 w-full" value={newUser.role} onChange={(e) => setNewUser((p) => ({ ...p, role: e.target.value }))}>
              <option value="viewer">viewer</option><option value="manager">manager</option><option value="admin">admin</option>
            </select>
          </label>
          <button className="btn btn-primary" disabled={!newUser.email || newUser.password.length < 8} onClick={() => void createUser()}>
            Tạo tài khoản
          </button>
        </div>
        {message && <p className="mt-3 text-sm">{message}</p>}
      </section>
    </div>
  );
}
