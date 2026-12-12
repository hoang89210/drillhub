"use client";

import { useEffect, useMemo, useState } from "react";
import BaselineArrayInput, { type BaselineDraft } from "@/components/BaselineArrayInput";
import { buildReportRaw, DEFAULT_PROBE_FACTOR, type ReportRawReading } from "@/lib/monitor/inclSheet";

interface Project { id: string; code: string; name: string }
interface Instrument { id: string; code: string }

const fmt = (v: number | null) => v === null || Number.isNaN(v) ? "—" : v.toFixed(2);

export default function ReportRawPanel({
  initialProjectId = "", initialInstrumentId = "", initialSurveyedAt = "",
}: {
  initialProjectId?: string;
  initialInstrumentId?: string;
  initialSurveyedAt?: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [projects, setProjects] = useState<Project[]>([]);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [instrumentId, setInstrumentId] = useState(initialInstrumentId);
  const [surveyedAt, setSurveyedAt] = useState(initialSurveyedAt || today);
  const [view, setView] = useState<ReportRawReading[]>([]);
  const [previous, setPrevious] = useState<ReportRawReading[] | null>(null);
  const [baselineDraft, setBaselineDraft] = useState<BaselineDraft[]>([]);
  const [previousAt, setPreviousAt] = useState<string | null>(null);
  const [factor, setFactor] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/monitor/projects").then((r) => r.json()).then((d) => {
      const list = (d.projects ?? []) as Project[];
      setProjects(list);
      if (!projectId && list[0]) setProjectId(list[0].id);
    }).catch(() => setMessage("Không tải được dự án."));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/monitor/instruments?projectId=${projectId}&typeCode=inclinometer`)
      .then((r) => r.json())
      .then((d) => {
        const list = (d.instruments ?? []) as Instrument[];
        setInstruments(list);
        if (!list.some((i) => i.id === instrumentId)) setInstrumentId(list[0]?.id ?? "");
      })
      .catch(() => setInstruments([]));
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = async () => {
    if (!projectId || !instrumentId) return;
    setBusy(true);
    setMessage("");
    const q = new URLSearchParams({ projectId, instrumentId, surveyedAt });
    const res = await fetch(`/api/monitor/report-raw?${q}`);
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setView([]);
      setMessage(data.message ?? "Không tải được số thô.");
      return;
    }
    const loaded = (data.view ?? []) as ReportRawReading[];
    setView(loaded);
    setPrevious(data.previous ?? null);
    setPreviousAt(data.previousAt ?? null);
    setFactor(data.factor ?? null);
    setBaselineDraft(loaded.map((r) => ({ depth: r.depth, diffA: null, diffB: null })));
  };

  const rows = useMemo(() => buildReportRaw({
    view,
    baseline: baselineDraft.flatMap((r) => r.diffA === null || r.diffB === null ? [] : [{ depth: r.depth, diffA: r.diffA, diffB: r.diffB }]),
    previous,
    sameAsBaseline: false,
    factor: factor ?? DEFAULT_PROBE_FACTOR,
  }), [view, baselineDraft, previous, factor]);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded border border-line bg-panel p-4 md:grid-cols-4">
        <label className="text-xs text-muted">Dự án
          <select className="input mt-1 w-full" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">— chọn —</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Điểm đo
          <select className="input mt-1 w-full" value={instrumentId} onChange={(e) => setInstrumentId(e.target.value)}>
            <option value="">— chọn —</option>
            {instruments.map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Ngày đang xem
          <input className="input mt-1 w-full" type="date" value={surveyedAt} onChange={(e) => setSurveyedAt(e.target.value)} />
        </label>
      </div>
      <BaselineArrayInput rows={baselineDraft} onChange={setBaselineDraft} />
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={busy || !instrumentId} onClick={() => void load()}>
          {busy ? "Đang dựng…" : "Xem Report_raw"}
        </button>
        {factor !== null && <span className="text-xs text-muted">Hệ số đã lưu: {factor}. Kỳ liền trước: {previousAt ?? "không có"}.</span>}
        {message && <span className="text-sm">{message}</span>}
      </div>
      <div className="overflow-x-auto rounded border border-line bg-panel">
        <table className="w-full text-xs">
          <thead className="text-muted">
            <tr>
              <th className="p-2" colSpan={7}>Hướng A</th>
              <th colSpan={7}>Hướng B</th>
            </tr>
            <tr>
              {["Độ sâu", "Cao độ", "A0", "A180", "Độ lệch (mm)", "Độ lệch tổng (mm)", "So với CK trước",
                "Độ sâu", "Cao độ", "B0", "B180", "Độ lệch (mm)", "Độ lệch tổng (mm)", "So với CK trước"].map((h) =>
                <th key={h} className="p-2 text-left">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.depth} className="border-t border-line">
                <td className="p-2">{fmt(r.depth)}</td><td>{fmt(r.depth)}</td>
                <td>{fmt(r.a0)}</td><td>{fmt(r.a180)}</td>
                <td>{fmt(r.incA)}</td><td>{fmt(r.cumA)}</td><td>{fmt(r.prevA)}</td>
                <td>{fmt(r.depth)}</td><td>{fmt(r.depth)}</td>
                <td>{fmt(r.b0)}</td><td>{fmt(r.b180)}</td>
                <td>{fmt(r.incB)}</td><td>{fmt(r.cumB)}</td><td>{fmt(r.prevB)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="p-3 text-muted" colSpan={14}>Chưa có bảng. Chọn ngày và bấm xem.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
