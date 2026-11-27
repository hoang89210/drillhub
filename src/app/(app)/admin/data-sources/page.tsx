import Link from "next/link";
import { headers } from "next/headers";
import { Panel } from "@/components/ui";
import { buildDeviceRows } from "@/lib/admin/devices";
import { can } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { INGEST_STATUSES, MAX_READINGS } from "@/lib/ingest/iot";
import { IOT_FIELDS } from "@/lib/ingest/iotMapping";
import { RIG_STATUS_COLOR, TIMELINE_LABEL } from "@/lib/rigs";
import { formatDateTimeVi } from "@/lib/util/dates";
import ExcelImportWizard from "./ExcelImportWizard";
import IotDevicesPanel from "./IotDevicesPanel";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "iot", label: "IoT — thiết bị & khoá API" },
  { key: "excel", label: "Excel — ánh xạ cột & lịch sử nhập" },
] as const;

export default async function DataSourcesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await currentSession();
  if (!can(session?.role, "configure")) {
    return (
      <Panel title="403 — Không có quyền">
        <p className="text-sm text-muted">Trang quản trị nguồn dữ liệu chỉ dành cho tài khoản quản trị (admin).</p>
      </Panel>
    );
  }
  const tab = (await searchParams).tab === "excel" ? "excel" : "iot";
  const { repo, snap } = await getLiveSnapshot();
  const [migration0005, rules, keys, profiles, batches] = await Promise.all([repo.hasDataSourceTables(), repo.listAlertRules(), repo.listIotKeys(), repo.listMappingProfiles(), repo.listImportBatches(30)]);
  const devices = buildDeviceRows(snap, rules, keys);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "drillhub.example";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const endpoint = `${proto}://${host}/api/iot/ingest`;
  const exampleDevice = devices.find((d) => d.rigCode)?.deviceId ?? "DEV-01";
  const examplePayload = {
    device_id: exampleDevice,
    readings: [{ ts: "2026-11-27T08:30:00+07:00", lat: 21.0285, lon: 105.7823, depth_m: 24.6, rop_m_h: 1.2, torque_knm: 3.1, pressure_bar: 32.5, rpm: 220, status: "drilling" }],
  };
  const curl = `curl -X POST '${endpoint}' \\\n  -H 'content-type: application/json' \\\n  -H 'x-api-key: <KHOA_THIET_BI>' \\\n  --data '${JSON.stringify(examplePayload)}'`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Nguồn dữ liệu</h1>
          <p className="text-xs text-muted">Quản trị thiết bị IoT, khoá API theo thiết bị, ánh xạ trường dữ liệu và nhập Excel. Chỉ dành cho quản trị viên.</p>
        </div>
        <div className="flex gap-1 rounded-lg border border-line bg-panel p-1 text-sm">
          {TABS.map((t) => (
            <Link key={t.key} href={`/admin/data-sources?tab=${t.key}`} className={`rounded-md px-3 py-1.5 font-medium ${tab === t.key ? "bg-sky-600 text-white" : "text-muted hover:text-fg"}`}>
              {t.label}
            </Link>
          ))}
        </div>
      </div>

      {!migration0005 ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Cơ sở dữ liệu chưa áp dụng <b>migration 0005</b>: khoá API theo thiết bị, cấu hình thiết bị, mẫu ánh xạ và lưu file gốc tạm thời chưa dùng được (thao tác ghi trả về 503).
          Nhập Excel và ingest bằng INGEST_API_KEY vẫn hoạt động bình thường.
        </div>
      ) : null}

      {tab === "iot" ? (
        <>
          <IotDevicesPanel
            devices={devices}
            keys={keys}
            fields={IOT_FIELDS.map((f) => ({ key: f.key, label: f.label, unit: f.unit, units: Object.keys(f.units), numeric: f.numeric }))}
            migration0005={migration0005}
          />
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Endpoint nhận dữ liệu IoT">
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs text-muted">POST (JSON, tối đa {MAX_READINGS} bản ghi/lần, ≤ 1 MB)</div>
                  <code className="mt-1 block break-all rounded-md bg-slate-950/70 px-3 py-2 text-sky-200">{endpoint}</code>
                </div>
                <div className="text-xs text-muted">
                  Header <code>x-api-key</code>: khoá của chính thiết bị đó (tạo ở bảng trên) hoặc khoá chung của dự án. Không đặt khoá trong URL. Trả về <b>202</b> kèm số bản ghi nhận/loại;
                  400 dữ liệu sai · 401 sai khoá · 403 khoá không thuộc device_id · 413 quá lớn.
                </div>
                <div>
                  <div className="mb-1 text-xs font-semibold text-muted">Ví dụ curl (thay &lt;KHOA_THIET_BI&gt;)</div>
                  <pre className="overflow-x-auto rounded-md bg-slate-950/70 p-3 text-[12px] leading-5 text-slate-200">{curl}</pre>
                </div>
                <div>
                  <div className="mb-1 text-xs font-semibold text-muted">JSON payload</div>
                  <pre className="overflow-x-auto rounded-md bg-slate-950/70 p-3 text-[12px] leading-5 text-slate-200">{JSON.stringify(examplePayload, null, 2)}</pre>
                </div>
              </div>
            </Panel>
            <Panel title="Trường dữ liệu & trạng thái">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Trường hệ thống</th>
                    <th>Ý nghĩa</th>
                    <th>Đơn vị lưu</th>
                    <th>Đơn vị nguồn chấp nhận</th>
                  </tr>
                </thead>
                <tbody>
                  {IOT_FIELDS.map((f) => (
                    <tr key={f.key}>
                      <td>
                        <code>{f.key}</code>
                      </td>
                      <td>{f.label}</td>
                      <td className="whitespace-nowrap">{f.unit}</td>
                      <td className="text-xs text-muted">{Object.keys(f.units).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 text-xs font-semibold text-muted">6 trạng thái IoT (down / offline được tính là dừng máy)</div>
              <div className="mt-1 flex flex-wrap gap-2">
                {INGEST_STATUSES.map((s) => (
                  <span key={s} className="badge" style={{ background: `${RIG_STATUS_COLOR[s]}26`, color: RIG_STATUS_COLOR[s] }}>
                    <code>{s}</code>&nbsp;· {TIMELINE_LABEL[s] ?? s}
                  </span>
                ))}
              </div>
            </Panel>
          </div>
        </>
      ) : (
        <>
          <ExcelImportWizard profiles={profiles} migration0005={migration0005} />
          <Panel title="Lịch sử nhập Excel">
            <div className="max-h-[420px] overflow-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Lúc</th>
                    <th>Người nhập</th>
                    <th>File</th>
                    <th className="num">Tổng dòng</th>
                    <th className="num">OK</th>
                    <th className="num">Lỗi</th>
                    <th>File gốc</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td className="whitespace-nowrap text-muted">{formatDateTimeVi(b.createdAt)}</td>
                      <td>{b.uploadedBy || "—"}</td>
                      <td className="max-w-[280px] truncate" title={b.filename}>
                        {b.filename}
                      </td>
                      <td className="num">{b.rowsTotal}</td>
                      <td className="num text-emerald-300">{b.rowsOk}</td>
                      <td className={`num ${b.rowsError ? "text-red-300" : ""}`}>{b.rowsError}</td>
                      <td>
                        {b.hasFile ? (
                          <a className="text-sky-300" href={`/api/admin/import/${b.id}/file`}>
                            Tải lại
                          </a>
                        ) : (
                          <span className="text-xs text-muted">không lưu</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {batches.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-muted">
                        Chưa có lần nhập nào.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
