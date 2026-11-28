"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ReportsPanel from "./ReportsPanel";

interface Project { id: string; code: string; name: string; client_name: string | null; owner_name: string | null }

export default function PortalPanel() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/monitor/portal")
      .then((r) => r.json())
      .then((d) => {
        const list = (d.projects ?? []) as Project[];
        setProjects(list);
        if (list[0]) setSelected(list[0].id);
        if (d.note) setMessage(d.note);
      })
      .catch(() => setMessage("Không tải được dự án."));
  }, []);

  return (
    <div className="space-y-4">
      <div className="rounded border border-line bg-panel p-4">
        <h2 className="mb-2 text-lg font-semibold">Dự án bạn được xem</h2>
        {projects.length === 0 && <p className="text-sm text-muted">Chưa có dự án nào được gán cho tài khoản này.</p>}
        <div className="grid gap-2 md:grid-cols-3">
          {projects.map((p) => (
            <div key={p.id} className="rounded border border-line p-3">
              <b>{p.code}</b> — {p.name}
              <div className="mt-2 flex gap-2">
                <Link className="btn" href={`/dashboard?projectId=${p.id}`}>Mặt bằng & biểu đồ</Link>
                <a className="btn" href={`/api/monitor/report?projectId=${p.id}&kind=monthly`}>Báo cáo PDF</a>
              </div>
            </div>
          ))}
        </div>
        {message && <p className="mt-2 text-sm text-muted">{message}</p>}
        {selected && <ReportsPanel projectId={selected} canManage={false} />}
      </div>
    </div>
  );
}
