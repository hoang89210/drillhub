import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDeviceRows } from "@/lib/admin/devices";
import { evaluateAlerts } from "@/lib/alerts/engine";
import { DEFAULT_RULES } from "@/lib/alerts/rules";
import { alertsResponse, isAlertStatusFilter } from "@/lib/alerts/filter";
import { SESSION_COOKIE, signSession } from "@/lib/auth/session";
import { MemoryRepository } from "@/lib/data/memory";
import type { AlertEvent } from "@/lib/domain/types";
import { DEVICE_KEY_RE, generateDeviceKey, hashDeviceKey, looksLikeDeviceKey } from "@/lib/ingest/deviceKeys";
import { parseWorkbook } from "@/lib/ingest/excel";
import { parseIotBody } from "@/lib/ingest/iot";
import { applyDeviceMapping, mapReading, validateFieldMap } from "@/lib/ingest/iotMapping";
import { inspectWorkbook, suggestMapping, validateMapping } from "@/lib/ingest/mapping";
import { generateSnapshot } from "@/lib/sim/seed";
import { qaExists, qaPath } from "./helpers";

const NOW = new Date("2026-11-27T10:00:00Z");
const ASOF = "2026-11-27";
const freshRepo = () => new MemoryRepository(generateSnapshot({ asOf: ASOF, now: NOW }));

afterEach(() => {
  vi.unstubAllEnvs();
  (globalThis as { __drillRepo?: unknown }).__drillRepo = undefined;
});

describe("per-device IoT API keys", () => {
  it("format, ~256-bit secret, hash only, prefix is a non-secret display part", () => {
    const a = generateDeviceKey();
    const b = generateDeviceKey();
    expect(a.key).toMatch(DEVICE_KEY_RE);
    expect(a.key.startsWith(`${a.prefix}_`)).toBe(true);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).toBe(hashDeviceKey(a.key));
    expect(a.hash).not.toContain(a.key.slice(13));
    expect(a.key).not.toBe(b.key);
    expect(looksLikeDeviceKey("dhk_123")).toBe(false);
    expect(looksLikeDeviceKey(` ${a.key}`)).toBe(false);
  });

  it("repository never returns the hash or the plaintext; revoked keys stop matching", async () => {
    const repo = freshRepo();
    const k = generateDeviceKey();
    await repo.createIotKey({ id: "k1", deviceId: "DEV-KD01", prefix: k.prefix, createdAt: NOW.toISOString(), createdBy: "admin@demo" }, k.hash);
    const listed = JSON.stringify(await repo.listIotKeys());
    expect(listed).not.toContain(k.hash);
    expect(listed).not.toContain(k.key);
    expect((await repo.findIotKeyByHash(k.hash))?.deviceId).toBe("DEV-KD01");
    expect(await repo.revokeIotKey("k1", "admin@demo", NOW.toISOString())).toBe(1);
    expect(await repo.findIotKeyByHash(k.hash)).toBeNull();
    expect(await repo.revokeIotKey("k1", "admin@demo", NOW.toISOString())).toBe(0);
  });
});

describe("ingest auth: global INGEST_API_KEY + per-device keys", () => {
  const body = (dev: string) => JSON.stringify({ device_id: dev, readings: [{ ts: new Date(Date.now() - 60_000).toISOString(), lat: 21.02, lon: 105.8, depth_m: 1, rop_m_h: 1, torque_knm: 1, pressure_bar: 1, rpm: 1, status: "idle" }] });

  it("device key works for its own device only; revoked => 401; global key still works; query/other keys 401", async () => {
    vi.stubEnv("DATA_SOURCE", "memory");
    vi.stubEnv("INGEST_API_KEY", "global-test-key-0123456789");
    const { getRepository } = await import("@/lib/data");
    const { authenticateIngest, ingestIotBody } = await import("@/lib/ingest/iotPipeline");
    const repo = await getRepository();
    const k = generateDeviceKey();
    await repo.createIotKey({ id: "kk", deviceId: "DEV-KD01", prefix: k.prefix, createdAt: new Date().toISOString(), createdBy: "admin@demo" }, k.hash);

    const auth = await authenticateIngest(k.key);
    expect(auth).toMatchObject({ kind: "device", deviceId: "DEV-KD01" });
    const ok = await ingestIotBody(body("DEV-KD01"), auth as never);
    expect(ok.status).toBe(202);
    expect(ok.body.accepted).toBe(1);
    expect((await repo.listIotKeys())[0].lastUsedAt).toBeTruthy();

    const other = await ingestIotBody(body("DEV-KD02"), auth as never);
    expect(other.status).toBe(403);
    expect(other.body.error).toBe("DEVICE_MISMATCH");

    expect(await authenticateIngest("global-test-key-0123456789")).toEqual({ kind: "global" });
    expect(await authenticateIngest(generateDeviceKey().key)).toMatchObject({ status: 401 });
    expect(await authenticateIngest(null)).toMatchObject({ status: 401 });

    await repo.revokeIotKey("kk", "admin@demo", new Date().toISOString());
    expect(await authenticateIngest(k.key)).toMatchObject({ status: 401 });
  });

  it("without INGEST_API_KEY a device key still authenticates (no 503)", async () => {
    vi.stubEnv("DATA_SOURCE", "memory");
    vi.stubEnv("INGEST_API_KEY", "");
    const { getRepository } = await import("@/lib/data");
    const { authenticateIngest } = await import("@/lib/ingest/iotPipeline");
    const repo = await getRepository();
    const k = generateDeviceKey();
    await repo.createIotKey({ id: "k2", deviceId: "DEV-KD03", prefix: k.prefix, createdAt: new Date().toISOString(), createdBy: "a" }, k.hash);
    expect(await authenticateIngest(k.key)).toMatchObject({ kind: "device", deviceId: "DEV-KD03" });
    expect(await authenticateIngest(null)).toMatchObject({ status: 503 });
  });
});

describe("IoT field mapping per device", () => {
  it("validates system fields, units, duplicate sources", () => {
    expect(validateFieldMap({ depth_m: { source: "bit_depth_ft", unit: "ft" } })).toMatchObject({ ok: true });
    expect(validateFieldMap({ nope: { source: "x", unit: "m" } })).toMatchObject({ ok: false });
    expect(validateFieldMap({ depth_m: { source: "d", unit: "furlong" } })).toMatchObject({ ok: false });
    expect(validateFieldMap({ depth_m: { source: "x", unit: "m" }, rpm: { source: "x", unit: "vòng/phút" } })).toMatchObject({ ok: false });
    // identity entries are dropped (nothing to store)
    expect(validateFieldMap({ depth_m: { source: "depth_m", unit: "m" } })).toEqual({ ok: true, map: {} });
  });

  it("renames + converts units before validation (vendor payload from test-data/)", () => {
    const vendor = readFileSync("test-data/iot/payload_vendor-format_DEV-KD01.json", "utf8");
    const fieldMap = validateFieldMap({
      ts: { source: "time" },
      lat: { source: "latitude" },
      lon: { source: "longitude" },
      depth_m: { source: "bit_depth_ft", unit: "ft" },
      rop_m_h: { source: "rop_ft_h", unit: "ft/h" },
      torque_knm: { source: "torque_nm", unit: "N·m" },
      pressure_bar: { source: "pump_psi", unit: "psi" },
      status: { source: "state" },
    });
    expect(fieldMap.ok).toBe(true);
    const devices = [{ deviceId: "DEV-KD01", kind: "device" as const, silenceMinutes: 15, fieldMap: fieldMap.ok ? fieldMap.map : {} }];
    // without mapping the vendor payload is rejected item-by-item
    const raw = parseIotBody(vendor, new Date("2026-11-27T10:30:00Z"));
    expect(raw.ok && raw.readings.length).toBe(0);
    const mapped = parseIotBody(applyDeviceMapping(vendor, devices), new Date("2026-11-27T10:30:00Z"));
    expect(mapped.ok).toBe(true);
    if (!mapped.ok) return;
    expect(mapped.errors).toEqual([]);
    expect(mapped.readings).toHaveLength(3);
    const v = JSON.parse(vendor).readings[0];
    expect(mapped.readings[0].depth).toBeCloseTo(v.bit_depth_ft * 0.3048, 2);
    expect(mapped.readings[0].torque).toBeCloseTo(v.torque_nm / 1000, 3);
    expect(mapped.readings[0].pressure).toBeCloseTo(v.pump_psi * 0.0689475729, 2);
    // other devices / no mapping => raw untouched
    expect(applyDeviceMapping(vendor, [])).toBe(vendor);
    expect(applyDeviceMapping("{not json", devices)).toBe("{not json");
    expect(mapReading({ a: 1 }, {})).toEqual({ a: 1 });
  });
});

describe("IoT-silence threshold per device", () => {
  it("device threshold overrides the rule's 15 min", () => {
    const snap = generateSnapshot({ asOf: ASOF, now: NOW });
    const rig = snap.rigs.find((r) => r.code === "KD-01")!;
    rig.status = "drilling";
    const last = new Date(NOW.getTime() - 8 * 60_000).toISOString();
    snap.iot = snap.iot.filter((r) => r.rigCode !== "KD-01");
    snap.iot.push({ rigCode: "KD-01", ts: last, lat: 21.02, lon: 105.8, status: "drilling" });
    const silent = (s: typeof snap) => evaluateAlerts(s, DEFAULT_RULES, { asOf: ASOF, now: NOW }).some((e) => e.dedupeKey === "iot_silence|KD-01");
    expect(silent(snap)).toBe(false); // 8 min < 15
    expect(silent({ ...snap, iotDevices: [{ deviceId: rig.iotDeviceId!, kind: "device", silenceMinutes: 5, fieldMap: {} }] })).toBe(true);
    expect(silent({ ...snap, iotDevices: [{ deviceId: rig.iotDeviceId!, kind: "device", silenceMinutes: 30, fieldMap: {} }] })).toBe(false);
  });

  it("device rows: effective threshold + source, keys counted, unlinked gateways listed", () => {
    const snap = generateSnapshot({ asOf: ASOF, now: NOW });
    snap.iotDevices = [
      { deviceId: "DEV-KD02", kind: "device", silenceMinutes: 7, fieldMap: {} },
      { deviceId: "GW-SITE-1", kind: "gateway", silenceMinutes: 30, fieldMap: {} },
    ];
    const rows = buildDeviceRows(snap, DEFAULT_RULES, [{ id: "1", deviceId: "DEV-KD02", prefix: "dhk_x", createdAt: "", createdBy: "" }], NOW);
    expect(rows.find((r) => r.deviceId === "DEV-KD01")).toMatchObject({ silenceMinutes: 15, silenceSource: "rule", rigCode: "KD-01" });
    expect(rows.find((r) => r.deviceId === "DEV-KD02")).toMatchObject({ silenceMinutes: 7, silenceSource: "device", activeKeys: 1 });
    expect(rows.find((r) => r.deviceId === "GW-SITE-1")).toMatchObject({ kind: "gateway", rigCode: undefined });
  });
});

async function vendorWorkbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const add = (name: string, rows: unknown[][]) => rows.forEach((r) => (wb.getWorksheet(name) ?? wb.addWorksheet(name)).addRow(r));
  add("May khoan", [["Mã máy", "Nhà thầu"], ["NT-01", "Nhà thầu A"]]);
  add("Ho khoan", [["Số hiệu hố", "Kinh do", "Vi do", "Sâu TK"], ["HK-1", 105.8, 21.02, 30], ["HK-2", 105.81, 21.02, 30]]);
  add("Nhat ky", [["Ngày khoan", "Ca", "Máy", "Hố", "Từ", "Đến", "Giờ chạy"], ["2026-11-20", 1, "NT-01", "HK-1", 0, 5, 8], ["2026-11-20", 2, "NT-01", "HK-1", 5, 9, 8], ["2026-11-20", 2, "NT-01", "HK-1", 5, 9, 8]]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const VENDOR_MAPPING = {
  sheets: { rigs: "May khoan", boreholes: "Ho khoan", sessions: "Nhat ky" },
  columns: {
    rigs: { code: "Mã máy", supplier: "Nhà thầu" },
    boreholes: { code: "Số hiệu hố", x: "Kinh do", y: "Vi do", designDepth: "Sâu TK" },
    sessions: { date: "Ngày khoan", shift: "Ca", rigCode: "Máy", boreholeCode: "Hố", fromDepth: "Từ", toDepth: "Đến", runHours: "Giờ chạy" },
  },
};

describe("Excel column mapping", () => {
  const ctx = { existingRigCodes: new Set<string>(), existingHoles: new Map(), today: ASOF };

  it("a non-template file is rejected without mapping and parsed with it (duplicates still detected)", async () => {
    const bytes = await vendorWorkbook();
    const plain = await parseWorkbook(bytes, ctx);
    expect(plain.accepted).toBe(false);
    const v = validateMapping(JSON.stringify(VENDOR_MAPPING));
    expect(v.ok).toBe(true);
    const mapped = await parseWorkbook(bytes, { ...ctx, mapping: v.ok ? v.mapping : undefined });
    // the duplicate session pair (rows 3 and 4) rejects the file; both rows are listed
    expect(mapped.fileErrors.join(" ")).toMatch(/trùng khoá/);
    expect(mapped.issues.filter((i) => i.sheet === "Nhat ky").map((i) => i.row).sort()).toEqual([3, 4]);
  });

  it("mapping without the duplicate => accepted with all rows", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await vendorWorkbook()).buffer as ArrayBuffer);
    wb.getWorksheet("Nhat ky")!.spliceRows(4, 1);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const v = validateMapping(VENDOR_MAPPING);
    const r = await parseWorkbook(bytes, { ...ctx, mapping: v.ok ? v.mapping : undefined });
    expect(r.fileErrors).toEqual([]);
    expect(r.accepted).toBe(true);
    expect(r.counts).toMatchObject({ rigs: 1, boreholes: 2, sessions: 2 });
  });

  it("inspect lists sheets/headers and suggests a mapping (aliases, diacritics)", async () => {
    const info = await inspectWorkbook(await vendorWorkbook());
    expect("sheets" in info).toBe(true);
    if (!("sheets" in info)) return;
    expect(info.sheets.map((s) => s.name)).toEqual(["May khoan", "Ho khoan", "Nhat ky"]);
    expect(info.sheets[2].dataRows).toBe(3);
    const s = suggestMapping([{ name: "Rigs", hidden: false, headers: ["ma_may", "Nhà cung cấp"] }]);
    expect(s.sheets?.rigs).toBe("Rigs");
    expect(s.columns?.rigs).toMatchObject({ code: "ma_may", supplier: "Nhà cung cấp" });
  });

  it("validateMapping rejects unknown keys and one source mapped twice", () => {
    expect(validateMapping({ sheets: { nope: "x" } })).toMatchObject({ ok: false });
    expect(validateMapping({ columns: { rigs: { nope: "x" } } })).toMatchObject({ ok: false });
    expect(validateMapping({ columns: { rigs: { code: "A", supplier: "a" } } })).toMatchObject({ ok: false });
    expect(validateMapping("{bad")).toMatchObject({ ok: false });
    expect(validateMapping("")).toEqual({ ok: true, mapping: {} });
  });

  it("memory repo: mapping profiles upsert by name; original file stored + downloadable", async () => {
    const repo = freshRepo();
    const p1 = await repo.saveMappingProfile({ id: "p1", name: "Nhà thầu A", mapping: VENDOR_MAPPING, createdBy: "a", createdAt: "t", updatedAt: "t" });
    const p2 = await repo.saveMappingProfile({ id: "p2", name: "Nhà thầu A", mapping: {}, createdBy: "a", createdAt: "t2", updatedAt: "t2" });
    expect(p2.id).toBe(p1.id);
    expect(await repo.listMappingProfiles()).toHaveLength(1);
    expect(await repo.deleteMappingProfile(p1.id)).toBe(1);
    const bytes = new Uint8Array([1, 2, 3]);
    await repo.importBatch({ rigs: [], boreholes: [], sessions: [], soilLayers: [], sptTests: [], coreRuns: [] }, { id: "b1", filename: "x.xlsx", createdAt: "t", uploadedBy: "admin@demo", rowsTotal: 0, rowsOk: 0, rowsError: 0, errors: [] });
    await repo.saveImportFile("b1", { filename: "x.xlsx", contentType: "application/x", sizeBytes: 3, sha256: "0".repeat(64), bytes });
    expect((await repo.getImportFile("b1"))?.bytes).toEqual(bytes);
    expect((await repo.listImportBatches())[0]).toMatchObject({ hasFile: true, uploadedBy: "admin@demo" });
  });
});

describe("QA P1 (a): GET /api/alerts status filter", () => {
  const ev = (id: string, status: AlertEvent["status"]) => ({ id, status }) as AlertEvent;
  const events = [ev("1", "open"), ev("2", "ack"), ev("3", "resolved")];
  it("ack events are returned and ?status=ack filters to them", () => {
    expect(alertsResponse(events, null)).toMatchObject({ open: [{ id: "1" }], ack: [{ id: "2" }], resolved: [{ id: "3" }] });
    expect((alertsResponse(events, "ack").events as AlertEvent[]).map((e) => e.id)).toEqual(["2"]);
    expect((alertsResponse(events, "active").events as AlertEvent[]).map((e) => e.id)).toEqual(["1", "2"]);
    expect(isAlertStatusFilter("ack")).toBe(true);
    expect(isAlertStatusFilter("toString")).toBe(false);
    expect(isAlertStatusFilter("bogus")).toBe(false);
  });
});

describe.skipIf(!qaExists("excel", "broken", "b18_duplicates_in_file.xlsx"))("QA P1 (b): b18 issues[] lists both rows of each duplicate pair", () => {
  it("Boreholes 2+12, DrillSessions 2+38", async () => {
    const r = await parseWorkbook(new Uint8Array(readFileSync(qaPath("excel", "broken", "b18_duplicates_in_file.xlsx"))), { existingRigCodes: new Set(), existingHoles: new Map() });
    expect(r.accepted).toBe(false);
    const rows = r.issues.map((i) => `${i.sheet}|${i.row}`);
    for (const want of ["Boreholes|2", "Boreholes|12", "DrillSessions|2", "DrillSessions|38"]) expect(rows).toContain(want);
  });
});

describe("QA P1 (c): login limiter per-IP bucket", () => {
  const login = async (email: string, ip: string, extra: Record<string, string> = {}) => {
    const { POST } = await import("@/app/api/auth/login/route");
    const req = new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip, ...extra }, body: JSON.stringify({ email, password: "wrong-password" }) });
    return (await POST(req)).status;
  };
  it("10 failures with 10 DIFFERENT emails from one IP => the 11th (new email) is 429; another IP is not blocked", async () => {
    vi.stubEnv("DATA_SOURCE", "memory");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("SESSION_SECRET", "test-secret-0123456789abcdef0123456789");
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push(await login(`ip-probe-${i}@example.invalid`, "203.0.113.7"));
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
    // a spoofed x-forwarded-for does not escape the platform IP bucket
    expect(await login("ip-probe-x@example.invalid", "203.0.113.7", { "x-forwarded-for": "198.51.100.1" })).toBe(429);
    expect(await login("ip-probe-y@example.invalid", "198.51.100.9")).toBe(401);
  });
});

describe("admin area access (proxy)", () => {
  const SECRET = "test-secret-0123456789abcdef0123456789";
  const req = (path: string, role?: "admin" | "manager" | "viewer") => {
    const r = new NextRequest(`http://localhost${path}`);
    if (role) r.cookies.set(SESSION_COOKIE, signSession({ sub: `${role}@demo`, role, exp: Math.floor(Date.now() / 1000) + 3600, jti: "abcdefghijklmnop1234" }, SECRET));
    return r;
  };
  it("admin passes; manager/viewer 403 (page + API); anon redirect / 401", async () => {
    vi.stubEnv("SESSION_SECRET", SECRET);
    const { proxy } = await import("@/proxy");
    expect(proxy(req("/admin/data-sources", "admin")).status).toBe(200);
    expect(proxy(req("/api/admin/data-sources", "admin")).status).toBe(200);
    for (const role of ["manager", "viewer"] as const) {
      expect(proxy(req("/admin/data-sources", role)).status).toBe(403);
      const api = proxy(req("/api/admin/iot/keys", role));
      expect(api.status).toBe(403);
      expect(await api.json()).toMatchObject({ error: "FORBIDDEN" });
    }
    const anon = proxy(req("/admin/data-sources"));
    expect([302, 307]).toContain(anon.status);
    expect(anon.headers.get("location")).toContain("/login");
    expect(proxy(req("/api/admin/data-sources")).status).toBe(401);
    // non-admin pages unaffected
    expect(proxy(req("/dashboard", "viewer")).status).toBe(200);
  });
});

describe("test-data/ (synthetic demo raw files)", () => {
  it("Excel files import cleanly; IoT payloads match the ingest contract; no secrets", async () => {
    for (const f of ["hanoi-metro-l5_ho-khoan-core-log_day-du.xlsx", "hanoi-metro-l5_ca-khoan-hang-ngay.xlsx"]) {
      const r = await parseWorkbook(new Uint8Array(readFileSync(`test-data/excel/${f}`)), { existingRigCodes: new Set(), existingHoles: new Map(), today: ASOF });
      expect(r.accepted, f).toBe(true);
      expect(r.rowsError, f).toBe(0);
    }
    const p = parseIotBody(readFileSync("test-data/iot/payload_DEV-KD01.json", "utf8"), new Date("2026-11-27T10:30:00Z"));
    expect(p.ok && p.errors.length === 0 && p.readings.length === 12).toBe(true);
    const csv = readFileSync("test-data/iot/readings_48h.csv", "utf8");
    expect(csv.split("\n")[0]).toBe("device_id,rig_code,ts,lat,lon,depth_m,rop_m_h,torque_knm,pressure_bar,rpm,status");
    const geo = JSON.parse(readFileSync("test-data/geofence/hanoi-metro-l5_geofence.geojson", "utf8"));
    expect(geo.features[0].geometry.type).toBe("Polygon");
    const all = ["README.md", "iot/readings_48h.csv", "iot/payload_DEV-KD01.json", "geofence/hanoi-metro-l5_geofence.geojson"].map((f) => readFileSync(`test-data/${f}`, "utf8")).join("\n");
    expect(all).not.toMatch(/scrypt\$|dhk_[0-9a-f]{8}_|password\s*[:=]|sk_live|service_role/i);
  });
});
