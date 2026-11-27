"use client";

import { useEffect, useState, type ChangeEvent } from "react";

interface Project { id: string; code: string; name: string }
interface Instrument { id: string; code: string; type_code: string }
interface InclRow { depthM: number; aPlus?: number; aMinus?: number; bPlus?: number; bMinus?: number }

export default function FieldTools({ initialProjectId }: { initialProjectId?: string }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [instrumentId, setInstrumentId] = useState("");
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoNote, setPhotoNote] = useState("");
  const [attachments, setAttachments] = useState<Array<{ filename: string; created_at: string }>>([]);
  const [cycleNo, setCycleNo] = useState(1);
  const [surveyedAt, setSurveyedAt] = useState(new Date().toISOString().slice(0, 10));
  const [scale, setScale] = useState("");
  const [inclRows, setInclRows] = useState<InclRow[]>([{ depthM: -0.5 }]);
  const [csv, setCsv] = useState<File | null>(null);
  const [csvType, setCsvType] = useState("prism");

  useEffect(() => {
    fetch("/api/monitor/projects").then((r) => r.json()).then((d) => {
      const list = (d.projects ?? []) as Project[];
      setProjects(list);
      if (!projectId && list[0]) setProjectId(list[0].id);
    }).catch(() => setMessage("Không tải được dự án."));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/monitor/instruments?projectId=${projectId}`)
      .then((r) => r.json())
      .then((d) => setInstruments(d.instruments ?? []))
      .catch(() => setMessage("Không tải được điểm đo."));
  }, [projectId]);

  useEffect(() => {
    if (!instrumentId) {
      queueMicrotask(() => setAttachments([]));
      return;
    }
    let cancelled = false;
    fetch(`/api/monitor/attachments?instrumentId=${instrumentId}`)
      .then((r) => r.json())
      .then((d) => { if (!cancelled) setAttachments(d.attachments ?? []); })
      .catch(() => { if (!cancelled) setAttachments([]); });
    return () => { cancelled = true; };
  }, [instrumentId]);

  const uploadPhoto = async () => {
    if (!photo || !projectId || !instrumentId) return;
    const fd = new FormData();
    fd.set("projectId", projectId); fd.set("instrumentId", instrumentId);
    fd.set("kind", "crack"); fd.set("note", photoNote); fd.set("file", photo);
    const r = await fetch("/api/monitor/attachments", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok ? `Đã lưu ảnh ${d.sha256?.slice(0, 12)}…` : (d.message ?? "Lỗi_upload"));
    if (r.ok) {
      setPhoto(null); setPhotoNote("");
      const list = await fetch(`/api/monitor/attachments?instrumentId=${instrumentId}`).then((x) => x.json()).catch(() => ({}));
      setAttachments(list.attachments ?? []);
    }
  };

  const submitIncl = async () => {
    const r = await fetch("/api/monitor/incl-profiles", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId, instrumentId, cycleNo, surveyedAt,
        ...(scale ? { scalePerUnit: Number(scale) } : {}),
        rows: inclRows,
      }),
    });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok
      ? `Đã lưu ${inclRows.length} độ sâu · ${d.derivedRows ?? 0} giá trị cực trị. ${d.note ?? ""}`
      : (d.message ?? "Lỗi khi lưu profile."));
  };

  const uploadCsv = async () => {
    if (!csv || !projectId) return;
    const fd = new FormData();
    fd.set("projectId", projectId); fd.set("typeCode", csvType);
    fd.set("cycleNo", String(cycleNo)); fd.set("surveyedAt", surveyedAt); fd.set("file", csv);
    const r = await fetch("/api/monitor/files", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    setMessage(r.ok ? `Đã lưu ${d.rows ?? 0} điểm (bỏ qua ${d.skipped ?? 0}).` : (d.message ?? "Lỗi CSV."));
  };

  const setRow = (index: number, patch: Partial<InclRow>) =>
    setInclRows((prev) => prev.map((r, i) => i === index ? { ...r, ...patch } : r));
  const numEvent = (index: number, key: keyof InclRow) => (e: ChangeEvent<HTMLInputElement>) =>
    setRow(index, { [key]: e.target.value === "" ? undefined : Number(e.target.value) } as Partial<InclRow>);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded border border-line bg-panel p-4 md:grid-cols-4">
        <label className="text-xs text-muted">Dự án
          <select className="input mt-1 w-full" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">— chọn —</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Điểm đo
          <select className="input mt-1 w-full" value={instrumentId} onChange={(e) => setInstrumentId(e.target.value)}>
            <option value="">— chọn —</option>
            {instruments.map((i) => <option key={i.id} value={i.id}>{i.code} ({i.type_code})</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Chu kỳ
          <input className="input mt-1 w-full" type="number" min={1} value={cycleNo} onChange={(e) => setCycleNo(Number(e.target.value))} />
        </label>
        <label className="text-xs text-muted">Ngày đo
          <input className="input mt-1 w-full" type="date" value={surveyedAt} onChange={(e) => setSurveyedAt(e.target.value)} />
        </label>
      </div>

      <section className="rounded border border-line bg-panel p-4">
        <h2 className="mb-2 text-lg font-semibold">Ảnh vết nứt / hiện trường</h2>
        <div className="flex flex-wrap items-end gap-3">
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          <input className="input w-64" placeholder="Ghi chú ảnh" value={photoNote} onChange={(e) => setPhotoNote(e.target.value)} />
          <button className="btn btn-primary" disabled={!photo || !instrumentId} onClick={() => void uploadPhoto()}>Upload ảnh</button>
        </div>
        <ul className="mt-3 text-xs text-muted">
          {attachments.map((a, i) => <li key={i}>{a.filename} — {a.created_at}</li>)}
          {attachments.length === 0 && <li>Chưa có ảnh cho điểm này.</li>}
        </ul>
      </section>

      <section className="rounded border border-line bg-panel p-4">
        <h2 className="mb-2 text-lg font-semibold">Profile inclinometer theo độ sâu</h2>
        <label className="mb-2 block text-xs text-muted">Hệ số hiệu chuẩn (mm/đơn vị) — để trống nếu chưa có
          <input className="input mt-1 w-48" value={scale} onChange={(e) => setScale(e.target.value)} placeholder="vd 0.02" />
        </label>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted"><tr><th>Độ sâu (m)</th><th>A+</th><th>A−</th><th>B+</th><th>B−</th></tr></thead>
            <tbody>
              {inclRows.map((r, i) => (
                <tr key={i}>
                  {(["depthM", "aPlus", "aMinus", "bPlus", "bMinus"] as const).map((k) => (
                    <td key={k}><input className="input w-28" type="number" step="any"
                      value={r[k] ?? ""} onChange={numEvent(i, k)} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex gap-2">
          <button className="btn" onClick={() => setInclRows((p) => [...p, { depthM: -0.5 }])}>+ dòng</button>
          <button className="btn btn-primary" disabled={!instrumentId} onClick={() => void submitIncl()}>Lưu profile</button>
        </div>
      </section>

      <section className="rounded border border-line bg-panel p-4">
        <h2 className="mb-2 text-lg font-semibold">File toàn đạc / bình sai (CSV)</h2>
        <p className="mb-2 text-xs text-muted">Định dạng: <code>code,x,y,z[,ghi chú]</code> (settlement chỉ cần code,z).</p>
        <div className="flex flex-wrap items-end gap-3">
          <input type="file" accept=".csv,text/csv" onChange={(e) => setCsv(e.target.files?.[0] ?? null)} />
          <select className="input w-56" value={csvType} onChange={(e) => setCsvType(e.target.value)}>
            <option value="prism">Đỉnh tường (X/Y/Z)</option>
            <option value="crane_base">Móng cẩu (X/Y/Z)</option>
            <option value="strut">Văng chống (X/Y/Z)</option>
            <option value="settlement">Lún (Z)</option>
          </select>
          <button className="btn btn-primary" disabled={!csv} onClick={() => void uploadCsv()}>Import CSV</button>
        </div>
      </section>

      {message && <p className="text-sm">{message}</p>}
    </div>
  );
}
