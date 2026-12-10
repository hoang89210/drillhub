"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { enqueueEntry, listEntries, replayEntries } from "@/lib/offline/queue";
import InclAcfForm from "@/components/InclAcfForm";

interface Project { id: string; code: string; name: string }
interface Instrument { id: string; code: string; location_desc: string | null; status: string }
interface Reading {
  instrumentId: string; xM?: number; yM?: number; zM?: number;
  direction?: "X" | "Y"; dUpperMm?: number; dLowerMm?: number; hUpper?: number; hLower?: number;
  depthFromTopM?: number; lengthMm?: number; widthMm?: number; elevationM?: number; method?: string;
  note?: string; status?: "ok" | "obstructed" | "not_measured" | "invalid";
}

const TYPES = [
  ["prism", "Đỉnh tường vây (X/Y/Z)"], ["crane_base", "Móng cẩu (X/Y/Z)"],
  ["strut", "Văng chống (X/Y/Z)"], ["settlement", "Lún nền đường (cao độ Z)"],
  ["crane_tilt", "Nghiêng cẩu (cặp điểm)"], ["kingpost_tilt", "Nghiêng kingpost (cặp điểm)"],
  ["piezometer", "Mực nước ngầm"], ["crack_gauge", "Vết nứt tường"],
  ["slab_crack", "Vết nứt dầm sàn"], ["inclinometer", "Inclinometer"],
] as const;

const isTilt = (t: string) => t === "crane_tilt" || t === "kingpost_tilt";
const isPosition = (t: string) => ["prism", "crane_base", "strut"].includes(t);

export default function ManualEntryForm({ initialProjectId }: { initialProjectId?: string }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [typeCode, setTypeCode] = useState<string>("settlement");
  const [cycleNo, setCycleNo] = useState(1);
  const [surveyedAt, setSurveyedAt] = useState(new Date().toISOString().slice(0, 10));
  const [surveyor, setSurveyor] = useState("");
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [excelBusy, setExcelBusy] = useState(false);
  const replay = async () => {
    const result = await replayEntries(async (payload) => {
      const res = await fetch("/api/monitor/measurements", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
      });
      return res.ok;
    });
    setPending(listEntries().length);
    setMessage(`Đã gửi lại ${result.sent} chu kỳ; còn ${result.failed} lỗi.`);
  };

  useEffect(() => {
    queueMicrotask(() => setPending(listEntries().length));
    const onOnline = () => { void replay(); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    fetch("/api/monitor/projects").then((r) => r.json()).then((d) => {
      const list = (d.projects ?? []) as Project[];
      setProjects(list);
      if (!projectId && list[0]) setProjectId(list[0].id);
    }).catch(() => setMessage("Không tải được danh sách dự án."));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!projectId) return;
    localStorage.setItem("drillhub-project", projectId);
    fetch(`/api/monitor/instruments?projectId=${projectId}&typeCode=${typeCode}`)
      .then((r) => r.json())
      .then((d) => {
        setInstruments(d.instruments ?? []);
        setReadings(Object.fromEntries((d.instruments ?? []).map((i: Instrument) => [i.id, { instrumentId: i.id }])));
      })
      .catch(() => setMessage("Không tải được điểm đo."));
  }, [projectId, typeCode]);

  const update = (id: string, patch: Partial<Reading>) =>
    setReadings((prev) => ({ ...prev, [id]: { ...prev[id], instrumentId: id, ...patch } }));

  const submit = async () => {
    setBusy(true); setMessage("");
    const payload = {
      projectId, typeCode, cycleNo, surveyedAt, surveyor,
      readings: Object.values(readings),
    };
    try {
      const res = await fetch("/api/monitor/measurements", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
      });
      if (res.status >= 500) throw new Error("server");
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (res.ok) {
        setMessage(`Đã lưu ${Object.keys(readings).length} điểm · ${data.alerts?.opened ?? 0} cảnh báo mới.`);
      } else {
        setMessage(data.message ?? "Lỗi khi lưu số đo.");
      }
    } catch {
      enqueueEntry(payload);
      setPending(listEntries().length);
      setBusy(false);
      setMessage("Mất sóng hoặc lỗi máy chủ: chu kỳ đã xếp hàng, sẽ gửi lại khi có mạng.");
    }
  };

  const previewExcel = async () => {
    if (!excelFile || !projectId) return;
    setExcelBusy(true); setMessage("");
    const fd = new FormData();
    fd.set("file", excelFile);
    fd.set("projectId", projectId);
    fd.set("typeCode", typeCode);
    fd.set("cycleNo", String(cycleNo));
    fd.set("surveyedAt", surveyedAt);
    fd.set("surveyor", surveyor);
    fd.set("dryRun", "true");
    try {
      const res = await fetch("/api/monitor/measurements/excel", { method: "POST", body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage(d.message ?? "Không đọc được file Excel."); return; }
      const all = (d.allReadings ?? []) as Array<{ instrumentId: string } & Partial<Reading>>;
      setReadings((prev) => ({ ...prev, ...Object.fromEntries(all.map((r) => [r.instrumentId, { ...(prev[r.instrumentId] ?? { instrumentId: r.instrumentId }), ...r }])) }));
      setMessage(`Đã đọc ${d.matched} điểm từ Excel${d.unknown?.length ? ` · ${d.unknown.length} mã không khớp` : ""}. Kiểm tra bảng rồi bấm "Lưu chu kỳ này".`);
    } finally { setExcelBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded border border-line bg-panel p-4 md:grid-cols-4">
        <label className="text-xs text-muted">Dự án
          <select className="input mt-1 w-full" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">— chọn —</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Loại đo
          <select className="input mt-1 w-full" value={typeCode} onChange={(e) => setTypeCode(e.target.value)}>
            {TYPES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        {typeCode !== "inclinometer" && <>
          <label className="text-xs text-muted">Chu kỳ
            <input className="input mt-1 w-full" type="number" min={1} value={cycleNo} onChange={(e) => setCycleNo(Number(e.target.value))} />
          </label>
          <label className="text-xs text-muted">Ngày đo
            <input className="input mt-1 w-full" type="date" value={surveyedAt} onChange={(e) => setSurveyedAt(e.target.value)} />
          </label>
          <label className="text-xs text-muted md:col-span-2">Người đo
            <input className="input mt-1 w-full" value={surveyor} onChange={(e) => setSurveyor(e.target.value)} placeholder="Tên người đo" />
          </label>
        </>}
      </div>

      {typeCode === "inclinometer" ? <InclAcfForm projectId={projectId} /> : <>
      <div className="flex flex-wrap items-center gap-3 rounded border border-line bg-panel p-3 text-xs text-muted">
        <b className="text-sm">Nhập nhanh từ Excel</b>
        <input className="input w-72" type="file" accept=".xlsx,.xls" onChange={(e) => setExcelFile(e.target.files?.[0] ?? null)} />
        <button className="btn" disabled={excelBusy || !excelFile || !projectId} onClick={() => void previewExcel()}>
          {excelBusy ? "Đang đọc…" : "Đọc Excel vào bảng"}
        </button>
        <span>Định dạng: cột <code>mã điểm</code> + các cột số đo (x, y, z, d trên, d dưới, dài, rộng…). Chỉ xem trước, chưa lưu.</span>
      </div>

      <div className="overflow-x-auto rounded border border-line bg-panel">
        <table className="w-full text-xs">
          <thead className="text-muted">
            <tr>
              <th className="p-2 text-left">Điểm</th>
              {isPosition(typeCode) && <><th>X (m)</th><th>Y (m)</th><th>Z (m)</th></>}
              {typeCode === "settlement" && <th>Cao độ H (m)</th>}
              {isTilt(typeCode) && <><th>Phương</th><th>d trên (mm)</th><th>d dưới (mm)</th><th>h trên</th><th>h dưới</th></>}
              {typeCode === "piezometer" && <th>Mực nước từ đỉnh ống (m)</th>}
              {(typeCode === "crack_gauge" || typeCode === "slab_crack") && <><th>Dài (mm)</th><th>Rộng (mm)</th><th>Cao độ (m)</th></>}
              <th>Ghi chú</th><th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {instruments.map((i) => {
              const r = readings[i.id] ?? { instrumentId: i.id };
              const n = (key: keyof Reading) => (e: ChangeEvent<HTMLInputElement>) =>
                update(i.id, { [key]: e.target.value === "" ? undefined : Number(e.target.value) } as Partial<Reading>);
              return (
                <tr key={i.id} className="border-t border-line">
                  <td className="p-2"><b>{i.code}</b><div className="text-muted">{i.location_desc}</div></td>
                  {isPosition(typeCode) && <>
                    <td><input className="input w-32" type="number" step="any" value={r.xM ?? ""} onChange={n("xM")} /></td>
                    <td><input className="input w-32" type="number" step="any" value={r.yM ?? ""} onChange={n("yM")} /></td>
                    <td><input className="input w-32" type="number" step="any" value={r.zM ?? ""} onChange={n("zM")} /></td>
                  </>}
                  {typeCode === "settlement" && <td><input className="input w-32" type="number" step="any" value={r.zM ?? ""} onChange={n("zM")} /></td>}
                  {isTilt(typeCode) && <>
                    <td><select className="input w-20" value={r.direction ?? "X"} onChange={(e) => update(i.id, { direction: e.target.value as "X" | "Y" })}><option>X</option><option>Y</option></select></td>
                    <td><input className="input w-28" type="number" step="any" value={r.dUpperMm ?? ""} onChange={n("dUpperMm")} /></td>
                    <td><input className="input w-28" type="number" step="any" value={r.dLowerMm ?? ""} onChange={n("dLowerMm")} /></td>
                    <td><input className="input w-24" type="number" step="any" value={r.hUpper ?? ""} onChange={n("hUpper")} /></td>
                    <td><input className="input w-24" type="number" step="any" value={r.hLower ?? ""} onChange={n("hLower")} /></td>
                  </>}
                  {typeCode === "piezometer" && <td><input className="input w-40" type="number" step="any" value={r.depthFromTopM ?? ""} onChange={n("depthFromTopM")} /></td>}
                  {(typeCode === "crack_gauge" || typeCode === "slab_crack") && <>
                    <td><input className="input w-28" type="number" step="any" value={r.lengthMm ?? ""} onChange={n("lengthMm")} /></td>
                    <td><input className="input w-28" type="number" step="any" value={r.widthMm ?? ""} onChange={n("widthMm")} /></td>
                    <td><input className="input w-28" type="number" step="any" value={r.elevationM ?? ""} onChange={n("elevationM")} /></td>
                  </>}
                  <td><input className="input w-40" value={r.note ?? ""} onChange={(e) => update(i.id, { note: e.target.value })} /></td>
                  <td><select className="input w-32" value={r.status ?? "ok"} onChange={(e) => update(i.id, { status: e.target.value as Reading["status"] })}>
                    <option value="ok">OK</option><option value="obstructed">Vướng</option>
                    <option value="not_measured">Không đo</option><option value="invalid">Lỗi ô</option>
                  </select></td>
                </tr>
              );
            })}
            {instruments.length === 0 && <tr><td colSpan={12} className="p-3 text-muted">Dự án chưa có điểm đo của loại này (hãy import workbook trước).</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={busy || !projectId || instruments.length === 0} onClick={submit}>
          {busy ? "Đang lưu…" : "Lưu chu kỳ này"}
        </button>
        {pending > 0 && <button className="btn" onClick={() => void replay()}>Gửi lại {pending} chu kỳ chờ</button>}
        {message && <span className="text-sm">{message}</span>}
      </div>
      </>}
    </div>
  );
}
