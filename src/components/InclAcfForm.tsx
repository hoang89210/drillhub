"use client";

import { useEffect, useMemo, useState } from "react";
import { parseAcf } from "@/lib/ingest/acf";
import {
  DEFAULT_PROBE_FACTOR, editRaw, recompute, rowsFromProbe,
  type InclSheetRow, type RawKey,
} from "@/lib/monitor/inclSheet";

interface Instrument { id: string; code: string; location_desc: string | null; pipe_top_elevation_m: string | null }
interface Party { id: string; role: string; name: string }
interface Baseline { depth: number; diffA: number; diffB: number }

function matchHole(hole: string, instruments: Instrument[]): string {
  const norm = (s: string) => s.toLowerCase().replace(/[:_\s]/g, "-");
  return instruments.find((i) => norm(i.code) === norm(hole))?.id ?? "";
}

function cell(value: number | null, onChange?: (n: number | null) => void) {
  if (!onChange) return <span className="inline-block w-20 px-1 text-right">{value === null ? "—" : value}</span>;
  return (
    <input
      className="input w-20"
      type="number"
      step="any"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}

function diffsOf(rows: InclSheetRow[]) {
  return rows.flatMap((r) => r.a0 === null || r.a180 === null || r.b0 === null || r.b180 === null
    ? []
    : [{ depth: r.depth, diffA: r.a0 - r.a180, diffB: r.b0 - r.b180 }]);
}

export default function InclAcfForm({ projectId }: { projectId: string }) {
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState("");
  const [instrumentId, setInstrumentId] = useState("");
  const [surveyedAt, setSurveyedAt] = useState(new Date().toISOString().slice(0, 10));
  const [cycleNo, setCycleNo] = useState(1);
  const [factor, setFactor] = useState(DEFAULT_PROBE_FACTOR);
  const [machineNo, setMachineNo] = useState("");
  const [pointCode, setPointCode] = useState("");
  const [hole, setHole] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [probe, setProbe] = useState<Array<{ depthM: number; a0: number; a180: number; b0: number; b180: number }> | null>(null);
  const [touched, setTouched] = useState(false);
  const [rows, setRows] = useState<InclSheetRow[]>([]);
  const [avgLocks, setAvgLocks] = useState<Partial<Record<"avgA" | "avgB", number>>>({});
  const [baseline, setBaseline] = useState<Baseline[]>([]);
  const [baselineRows, setBaselineRows] = useState<InclSheetRow[]>([]);
  const [message, setMessage] = useState("");
  const [savedHref, setSavedHref] = useState("");
  const [busy, setBusy] = useState(false);

  const pipeTop = useMemo(() => {
    const raw = instruments.find((i) => i.id === instrumentId)?.pipe_top_elevation_m;
    return raw === null || raw === undefined || raw === "" ? undefined : Number(raw);
  }, [instruments, instrumentId]);

  const ctx = useMemo(() => ({
    factor, baseline, ...(pipeTop !== undefined && Number.isFinite(pipeTop) ? { pipeTopM: pipeTop } : {}), avgLocks,
  }), [factor, baseline, pipeTop, avgLocks]);

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/monitor/instruments?projectId=${projectId}&typeCode=inclinometer`)
      .then((r) => r.json())
      .then((d) => setInstruments(d.instruments ?? []))
      .catch(() => setMessage("Không tải được điểm inclinometer."));
    fetch(`/api/monitor/parties?projectId=${projectId}`)
      .then((r) => r.json())
      .then((d) => setParties(d.parties ?? []))
      .catch(() => setParties([]));
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !instrumentId) return;
    const q = new URLSearchParams({ projectId, instrumentId, surveyedAt });
    fetch(`/api/monitor/incl-acf?${q}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) return;
        if (typeof d.cycleNo === "number") setCycleNo(d.cycleNo);
      })
      .catch(() => setBaseline([]));
  }, [projectId, instrumentId, surveyedAt]);

  const sheet = useMemo(() => recompute(rows, ctx), [rows, ctx]);
  const shown = sheet.rows;

  const applyBaseline = (next: InclSheetRow[]) => {
    setBaselineRows(next);
    setBaseline(diffsOf(next));
  };

  const onBaselineFile = async (file: File | null) => {
    if (!file) return;
    const parsed = parseAcf(await file.text());
    setWarnings(parsed.warnings);
    if (!pointCode && parsed.hole) setPointCode(parsed.hole);
    applyBaseline(rowsFromProbe(parsed.readings, factor));
    setMessage(parsed.readings.length ? `Đã đọc ${parsed.readings.length} độ sâu kỳ đầu từ .acf.` : "File kỳ đầu không có số đọc.");
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    const parsed = parseAcf(await file.text());
    setHole(parsed.hole);
    setWarnings(parsed.warnings);
    if (parsed.surveyedAt) setSurveyedAt(parsed.surveyedAt);
    if (parsed.hole) setPointCode(parsed.hole);
    const matched = matchHole(parsed.hole, instruments);
    if (matched) setInstrumentId(matched);
    else setMessage(`Không thấy điểm trùng "${parsed.hole}". Hãy chọn điểm có sẵn, không tạo mới.`);
    setProbe(parsed.readings);
    setTouched(false);
    setAvgLocks({});
    setRows(rowsFromProbe(parsed.readings, factor));
  };

  const changeRaw = (index: number, key: RawKey, value: number | null) => {
    setTouched(true);
    const next = editRaw(shown, index, key, value, { ...ctx, avgLocks: {} });
    setRows(next.rows);
    setAvgLocks({});
  };
  const changeBaseline = (index: number, key: RawKey, value: number | null) => {
    const next = editRaw(baselineRows, index, key, value, { factor, baseline: [] }).rows
      .map((row) => ({ ...row, elevation: row.depth }));
    applyBaseline(next);
  };

  const save = async () => {
    if (!projectId || !instrumentId || shown.length === 0) return;
    setBusy(true);
    setMessage("");
    const party = parties.find((p) => p.id === partyId);
    const res = await fetch("/api/monitor/incl-acf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId, instrumentId, surveyedAt, cycleNo, factor,
        partyName: party ? `${party.name}` : undefined,
        machineNo, pointCode,
        avgA: avgLocks.avgA ?? sheet.avgA, avgB: avgLocks.avgB ?? sheet.avgB,
        rows: shown,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setMessage(res.ok ? `Đã lưu ${shown.length} độ sâu.` : (data.message ?? "Không lưu được bảng."));
    setSavedHref(res.ok ? `/reports/raw?${new URLSearchParams({ projectId, instrumentId, surveyedAt })}` : "");
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded border border-line bg-panel p-4 md:grid-cols-4">
        <label className="text-xs text-muted">Đối tác
          <select className="input mt-1 w-full" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
            <option value="">— không chọn —</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role})</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Chu kỳ (ngày)
          <input className="input mt-1 w-full" type="date" value={surveyedAt} onChange={(e) => setSurveyedAt(e.target.value)} />
        </label>
        <label className="text-xs text-muted">Số chu kỳ
          <input className="input mt-1 w-full" type="number" min={0} value={cycleNo} onChange={(e) => setCycleNo(Number(e.target.value))} />
        </label>
        <label className="text-xs text-muted">Số máy
          <input className="input mt-1 w-full" value={machineNo} onChange={(e) => setMachineNo(e.target.value)} placeholder="Số hiệu đầu đo" />
        </label>
        <label className="text-xs text-muted">Điểm quan trắc
          <input className="input mt-1 w-full" value={pointCode} onChange={(e) => setPointCode(e.target.value)} placeholder="B5:1" />
        </label>
        <label className="text-xs text-muted">Hệ số đầu đo
          <input className="input mt-1 w-full" type="number" step="any" value={factor} onChange={(e) => {
            const next = Number(e.target.value) || DEFAULT_PROBE_FACTOR;
            setFactor(next);
            if (probe && !touched) setRows(rowsFromProbe(probe, next));
          }} />
        </label>
        <label className="text-xs text-muted">Điểm đo {hole ? `(file: ${hole})` : ""}
          <select className="input mt-1 w-full" value={instrumentId} onChange={(e) => setInstrumentId(e.target.value)}>
            <option value="">— chọn —</option>
            {instruments.map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted md:col-span-2">Kỳ đầu (.acf)
          <input className="input mt-1 w-full" type="file" accept=".acf,text/plain" onChange={(e) => void onBaselineFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="text-xs text-muted md:col-span-2">File đo (.acf)
          <input className="input mt-1 w-full" type="file" accept=".acf,text/plain" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>

      {warnings.length > 0 && (
        <ul className="rounded border border-line bg-panel p-3 text-xs text-muted">
          {warnings.slice(0, 8).map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}

      <h2 className="text-lg font-semibold">Kỳ đầu</h2>
      <div className="overflow-x-auto rounded border border-line bg-panel">
        <table className="w-full text-xs">
          <thead className="text-muted">
            <tr>
              <th className="p-2 text-left">Depth</th><th>elevation</th><th>A_0</th><th>A_180</th><th>B_0</th><th>B_180</th>
            </tr>
          </thead>
          <tbody>
            {baselineRows.map((r, index) => (
              <tr key={`b-${r.depth}-${index}`} className="border-t border-line">
                <td className="p-1">{cell(r.depth, (n) => changeBaseline(index, "depth", n))}</td>
                <td className="p-1">{cell(r.depth, (n) => changeBaseline(index, "depth", n))}</td>
                <td className="p-1">{cell(r.a0, (n) => changeBaseline(index, "a0", n))}</td>
                <td className="p-1">{cell(r.a180, (n) => changeBaseline(index, "a180", n))}</td>
                <td className="p-1">{cell(r.b0, (n) => changeBaseline(index, "b0", n))}</td>
                <td className="p-1">{cell(r.b180, (n) => changeBaseline(index, "b180", n))}</td>
              </tr>
            ))}
            {baselineRows.length === 0 && <tr><td className="p-3 text-muted" colSpan={6}>Chọn file .acf kỳ đầu.</td></tr>}
          </tbody>
        </table>
      </div>

      <h2 className="text-lg font-semibold">Bảng số đọc</h2>
      <div className="overflow-x-auto rounded border border-line bg-panel">
        <table className="w-full text-xs">
          <thead className="text-muted">
            <tr>
              <th className="p-2" rowSpan={2}>Depth</th>
              <th rowSpan={2}>elevation</th>
              <th colSpan={4}>Reading</th>
              <th colSpan={2}>A Direction</th>
              <th colSpan={2}>B Direction</th>
              <th colSpan={4}>CheckSum</th>
            </tr>
            <tr>
              <th>A_0</th><th>A_180</th><th>B_0</th><th>B_180</th>
              <th>Incre. Dis.</th><th>Cucum. Dis.</th>
              <th>Incre. Dis.</th><th>Cucum. Dis.</th>
              <th>A0+A180</th><th>B0+B180</th><th>A-Aver.</th><th>B-Aver.</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, index) => (
              <tr key={`${r.depth}-${index}`} className="border-t border-line">
                <td className="p-1">{cell(r.depth, (n) => changeRaw(index, "depth", n))}</td>
                <td className="p-1">{cell(r.depth, (n) => changeRaw(index, "depth", n))}</td>
                <td className="p-1">{cell(r.a0, (n) => changeRaw(index, "a0", n))}</td>
                <td className="p-1">{cell(r.a180, (n) => changeRaw(index, "a180", n))}</td>
                <td className="p-1">{cell(r.b0, (n) => changeRaw(index, "b0", n))}</td>
                <td className="p-1">{cell(r.b180, (n) => changeRaw(index, "b180", n))}</td>
                <td className="p-1">{cell(r.incA)}</td>
                <td className="p-1">{cell(r.cumA)}</td>
                <td className="p-1">{cell(r.incB)}</td>
                <td className="p-1">{cell(r.cumB)}</td>
                <td className="p-1">{cell(r.sumA)}</td>
                <td className="p-1">{cell(r.sumB)}</td>
                <td className="p-1">{cell(sheet.avgA)}</td>
                <td className="p-1">{cell(sheet.avgB)}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td className="p-3 text-muted" colSpan={14}>Chọn file .acf để hiện bảng số đọc.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={busy || !instrumentId || shown.length === 0} onClick={() => void save()}>
          {busy ? "Đang lưu…" : "Lưu bảng"}
        </button>
        {savedHref && <a className="btn" href={savedHref}>Mở Report_raw</a>}
        {message && <span className="text-sm">{message}</span>}
      </div>
    </div>
  );
}
