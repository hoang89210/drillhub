"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import type { DeviceRow } from "@/lib/admin/devices";
import type { IotApiKeyRecord } from "@/lib/domain/types";

type FieldOpt = { key: string; label: string; unit: string; units: string[]; numeric: boolean };

const STATUS_COLOR: Record<string, string> = { drilling: "#22c55e", idle: "#f59e0b", moving: "#38bdf8", down: "#ef4444", offline: "#64748b", maintenance: "#a78bfa" };
const STATUS_LABEL: Record<string, string> = { drilling: "Đang khoan", idle: "Chờ", moving: "Di chuyển", down: "Hỏng", offline: "Mất kết nối", maintenance: "Bảo dưỡng" };

const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Bangkok", hour12: false }) : "—");

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

export default function IotDevicesPanel({ devices, keys, fields, migration0005 }: { devices: DeviceRow[]; keys: IotApiKeyRecord[]; fields: FieldOpt[]; migration0005: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [newKey, setNewKey] = useState<{ deviceId: string; key: string } | null>(null);
  const [test, setTest] = useState<{ deviceId: string; result: unknown } | null>(null);
  const [form, setForm] = useState<{ label: string; kind: "device" | "gateway"; silence: number; map: Record<string, { source: string; unit: string }> }>({ label: "", kind: "device", silence: 15, map: {} });

  const startEdit = (d: DeviceRow) => {
    if (open === d.deviceId) return setOpen(null);
    setOpen(d.deviceId);
    setMsg(null);
    setForm({
      label: d.label ?? "",
      kind: d.kind,
      silence: d.silenceMinutes,
      map: Object.fromEntries(fields.map((f) => [f.key, { source: d.fieldMap[f.key as keyof typeof d.fieldMap]?.source ?? "", unit: d.fieldMap[f.key as keyof typeof d.fieldMap]?.unit ?? f.unit }])),
    });
  };

  const save = async (deviceId: string) => {
    setBusy(true);
    const fieldMap = Object.fromEntries(Object.entries(form.map).filter(([, v]) => v.source.trim()));
    const r = await post("/api/admin/iot/devices", { deviceId, label: form.label, kind: form.kind, silenceMinutes: Number(form.silence), fieldMap });
    setBusy(false);
    setMsg(r.ok ? { tone: "ok", text: `Đã lưu cấu hình ${deviceId}.` } : { tone: "bad", text: r.json.message ?? `Lỗi ${r.status}` });
    if (r.ok) router.refresh();
  };

  const createKey = async (deviceId: string) => {
    const label = window.prompt(`Nhãn cho khoá mới của ${deviceId} (tuỳ chọn, ví dụ "gateway công trường"):`, "") ?? null;
    if (label === null) return;
    setBusy(true);
    const r = await post("/api/admin/iot/keys", { deviceId, label });
    setBusy(false);
    if (r.ok) {
      setNewKey({ deviceId, key: r.json.key });
      router.refresh();
    } else setMsg({ tone: "bad", text: r.json.message ?? `Lỗi ${r.status}` });
  };

  const revoke = async (k: IotApiKeyRecord) => {
    if (!window.confirm(`Thu hồi khoá ${k.prefix}… của ${k.deviceId}? Thiết bị dùng khoá này sẽ bị từ chối (401) ngay.`)) return;
    setBusy(true);
    const r = await post("/api/admin/iot/keys/revoke", { id: k.id });
    setBusy(false);
    setMsg(r.ok ? { tone: "ok", text: `Đã thu hồi khoá ${k.prefix}….` } : { tone: "bad", text: r.json.message ?? `Lỗi ${r.status}` });
    router.refresh();
  };

  const sendTest = async (deviceId: string, write: boolean) => {
    if (write && !window.confirm(`Ghi 1 bản ghi thử THẬT cho ${deviceId} (thời điểm hiện tại, vị trí/trạng thái gần nhất của máy)?`)) return;
    setBusy(true);
    const r = await post("/api/admin/iot/test", { deviceId, write });
    setBusy(false);
    setTest({ deviceId, result: r.json });
    if (write && r.ok) router.refresh();
  };

  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Thiết bị / gateway IoT gắn với máy khoan ({devices.length})</h2>
        <span className="text-xs text-muted">Gán thiết bị cho máy qua cột iot_device_id ở sheet Rigs (Excel).</span>
      </div>
      {msg ? <div className={`mb-3 rounded-md px-3 py-2 text-sm ${msg.tone === "ok" ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>{msg.text}</div> : null}
      {newKey ? (
        <div className="mb-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
          <div className="font-semibold text-emerald-200">Khoá mới cho {newKey.deviceId} — chỉ hiển thị MỘT lần</div>
          <div className="mt-1 text-xs text-emerald-100/80">Sao chép và cấu hình vào thiết bị ngay. Hệ thống chỉ lưu mã băm; nếu mất khoá, hãy thu hồi và tạo khoá mới.</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-slate-950/80 px-2 py-1 text-emerald-200" data-testid="new-device-key">
              {newKey.key}
            </code>
            <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(newKey.key)}>
              Sao chép
            </button>
            <button type="button" className="btn" onClick={() => setNewKey(null)}>
              Đã lưu, ẩn khoá
            </button>
          </div>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Thiết bị</th>
              <th>Máy khoan</th>
              <th>Trạng thái IoT</th>
              <th>Tín hiệu cuối</th>
              <th className="num">Ngưỡng mất tín hiệu</th>
              <th>Ánh xạ trường</th>
              <th className="num">Khoá hoạt động</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => {
              const dk = keys.filter((k) => k.deviceId === d.deviceId);
              const stale = d.minutesAgo != null && d.minutesAgo > d.silenceMinutes && d.rigStatus === "drilling";
              return (
                <Fragment key={d.deviceId}>
                  <tr>
                    <td>
                      <div className="font-semibold">{d.deviceId}</div>
                      <div className="text-xs text-muted">
                        {d.kind === "gateway" ? "Gateway" : "Thiết bị"}
                        {d.label ? ` · ${d.label}` : ""}
                      </div>
                    </td>
                    <td>{d.rigCode ? <a className="text-sky-300" href={`/rigs/${encodeURIComponent(d.rigCode)}`}>{d.rigCode}</a> : <span className="text-xs text-amber-300">chưa gán máy</span>}</td>
                    <td>
                      {d.rigStatus ? (
                        <span className="badge" style={{ background: `${STATUS_COLOR[d.rigStatus] ?? "#64748b"}26`, color: STATUS_COLOR[d.rigStatus] ?? "#94a3b8" }}>
                          {STATUS_LABEL[d.rigStatus] ?? d.rigStatus}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`whitespace-nowrap ${stale ? "text-amber-300" : "text-muted"}`}>
                      {d.minutesAgo == null ? "chưa có" : d.minutesAgo < 60 ? `${d.minutesAgo} phút trước` : `${Math.floor(d.minutesAgo / 60)} giờ trước`}
                      <div className="text-[11px]">{fmtTime(d.lastSeenAt)}</div>
                    </td>
                    <td className="num">
                      {d.silenceMinutes} phút
                      <div className="text-[11px] text-muted">{d.silenceSource === "device" ? "riêng thiết bị" : "theo luật chung"}</div>
                    </td>
                    <td className="text-xs">{Object.keys(d.fieldMap).length ? <span className="text-sky-300">{Object.keys(d.fieldMap).length} trường tuỳ chỉnh</span> : <span className="text-muted">chuẩn (mặc định)</span>}</td>
                    <td className="num">{d.activeKeys}</td>
                    <td className="whitespace-nowrap text-right">
                      <button type="button" className="btn" onClick={() => startEdit(d)}>
                        {open === d.deviceId ? "Đóng" : "Cấu hình"}
                      </button>
                    </td>
                  </tr>
                  {open === d.deviceId ? (
                    <tr>
                      <td colSpan={8} className="bg-slate-950/40">
                        <div className="grid gap-4 p-2 xl:grid-cols-2">
                          <div className="space-y-3">
                            <div className="grid grid-cols-3 gap-2 text-xs">
                              <label className="col-span-3 sm:col-span-1">
                                <span className="text-muted">Nhãn</span>
                                <input className="input mt-1 w-full" value={form.label} maxLength={200} onChange={(e) => setForm({ ...form, label: e.target.value })} />
                              </label>
                              <label>
                                <span className="text-muted">Loại</span>
                                <select className="input mt-1 w-full" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "device" | "gateway" })}>
                                  <option value="device">Thiết bị</option>
                                  <option value="gateway">Gateway</option>
                                </select>
                              </label>
                              <label>
                                <span className="text-muted">Ngưỡng mất tín hiệu (phút)</span>
                                <input className="input mt-1 w-full" type="number" min={1} max={10080} value={form.silence} onChange={(e) => setForm({ ...form, silence: Number(e.target.value) })} />
                              </label>
                            </div>
                            <div>
                              <div className="mb-1 text-xs font-semibold text-muted">Ánh xạ trường (để trống = dùng tên chuẩn)</div>
                              <table className="tbl">
                                <thead>
                                  <tr>
                                    <th>Trường hệ thống</th>
                                    <th>Tên trường của thiết bị</th>
                                    <th>Đơn vị gửi</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {fields.map((f) => (
                                    <tr key={f.key}>
                                      <td>
                                        <code>{f.key}</code>
                                        <div className="text-[11px] text-muted">
                                          {f.label} · lưu: {f.unit}
                                        </div>
                                      </td>
                                      <td>
                                        <input className="input w-full" placeholder={f.key} value={form.map[f.key]?.source ?? ""} maxLength={64} onChange={(e) => setForm({ ...form, map: { ...form.map, [f.key]: { ...form.map[f.key], source: e.target.value } } })} />
                                      </td>
                                      <td>
                                        <select className="input" value={form.map[f.key]?.unit ?? f.unit} disabled={f.units.length < 2} onChange={(e) => setForm({ ...form, map: { ...form.map, [f.key]: { ...form.map[f.key], unit: e.target.value } } })}>
                                          {f.units.map((u) => (
                                            <option key={u} value={u}>
                                              {u}
                                            </option>
                                          ))}
                                        </select>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <button type="button" className="btn btn-primary" disabled={busy || !migration0005} onClick={() => save(d.deviceId)}>
                              Lưu cấu hình thiết bị
                            </button>
                          </div>
                          <div className="space-y-3">
                            <div>
                              <div className="mb-1 flex items-center justify-between">
                                <span className="text-xs font-semibold text-muted">Khoá API của thiết bị</span>
                                <button type="button" className="btn" disabled={busy || !migration0005} onClick={() => createKey(d.deviceId)}>
                                  + Tạo khoá mới
                                </button>
                              </div>
                              <table className="tbl">
                                <thead>
                                  <tr>
                                    <th>Khoá</th>
                                    <th>Tạo</th>
                                    <th>Dùng lần cuối</th>
                                    <th />
                                  </tr>
                                </thead>
                                <tbody>
                                  {dk.map((k) => (
                                    <tr key={k.id} className={k.revokedAt ? "opacity-50" : ""}>
                                      <td>
                                        <code>{k.prefix}_…</code>
                                        {k.label ? <div className="text-[11px] text-muted">{k.label}</div> : null}
                                      </td>
                                      <td className="text-xs text-muted">
                                        {fmtTime(k.createdAt)}
                                        <div>{k.createdBy}</div>
                                      </td>
                                      <td className="text-xs text-muted">{fmtTime(k.lastUsedAt)}</td>
                                      <td className="text-right">
                                        {k.revokedAt ? (
                                          <span className="text-xs text-muted">đã thu hồi {fmtTime(k.revokedAt)}</span>
                                        ) : (
                                          <button type="button" className="btn" disabled={busy} onClick={() => revoke(k)}>
                                            Thu hồi
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                  {dk.length === 0 ? (
                                    <tr>
                                      <td colSpan={4} className="text-xs text-muted">
                                        Chưa có khoá riêng — thiết bị đang dùng khoá chung của dự án (nếu có).
                                      </td>
                                    </tr>
                                  ) : null}
                                </tbody>
                              </table>
                            </div>
                            <div>
                              <div className="mb-1 text-xs font-semibold text-muted">Gửi bản ghi thử (theo tên trường/đơn vị của thiết bị, qua đúng luồng ingest)</div>
                              <div className="flex flex-wrap gap-2">
                                <button type="button" className="btn" disabled={busy || !d.rigCode} onClick={() => sendTest(d.deviceId, false)}>
                                  Kiểm tra (không ghi)
                                </button>
                                <button type="button" className="btn btn-primary" disabled={busy || !d.rigCode} onClick={() => sendTest(d.deviceId, true)}>
                                  Gửi bản ghi thử
                                </button>
                              </div>
                              {test && test.deviceId === d.deviceId ? (
                                <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-slate-950/80 p-2 text-[11px] leading-4 text-slate-200" data-testid="iot-test-result">
                                  {JSON.stringify(test.result, null, 2)}
                                </pre>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {devices.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-muted">
                  Chưa có thiết bị nào. Gán iot_device_id cho máy ở sheet Rigs rồi nhập Excel.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
