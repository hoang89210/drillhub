import ExcelJS from "exceljs";
import type { DataSnapshot } from "@/lib/domain/types";
import { SHEETS } from "@/lib/ingest/template";
import { LINE5_ALIGNMENT } from "./seed";

/**
 * Export the SIMULATED Hanoi Metro Line 5 demo snapshot as raw files in the import formats
 * (test-data/): Excel in the locked template, IoT JSON/CSV in the ingest contract, geofence GeoJSON.
 * Pure (no I/O) so it is unit-testable; scripts/gen-test-data.ts writes the files.
 */
type Sheets = Partial<Record<(typeof SHEETS)[number]["key"], unknown[][]>>;

async function workbook(sheets: Sheets, title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "DrillHub (DỮ LIỆU GIẢ LẬP)";
  wb.title = title;
  for (const spec of SHEETS) {
    const rows = sheets[spec.key];
    if (!rows) continue;
    const cols = spec.columns.filter((c) => c.key !== "legacySpt");
    const ws = wb.addWorksheet(spec.name);
    ws.addRow(cols.map((c) => c.header));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.columns = cols.map((c) => ({ width: Math.max(12, c.header.length + 4) }));
    for (const r of rows) ws.addRow(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const order = (key: (typeof SHEETS)[number]["key"]) => SHEETS.find((s) => s.key === key)!.columns.filter((c) => c.key !== "legacySpt").map((c) => c.key);
const row = (key: (typeof SHEETS)[number]["key"], o: Record<string, unknown>) => order(key).map((k) => (o[k] === undefined || o[k] === null ? null : o[k]));

export function sheetRows(snap: DataSnapshot) {
  const rigs = snap.rigs.map((r) => row("rigs", { code: r.code, rigType: r.rigType, supplier: r.supplier, iotDeviceId: r.iotDeviceId, status: r.status }));
  const boreholes = snap.boreholes.map((b) =>
    row("boreholes", {
      code: b.code,
      x: b.x,
      y: b.y,
      crs: b.crs,
      elevation: b.elevation,
      designDepth: b.designDepth,
      plannedStart: b.plannedStart,
      plannedEnd: b.plannedEnd,
      groundwaterDepth: b.groundwaterDepth,
      chainage: b.chainage,
      siteCode: b.siteCode,
    }),
  );
  const coreBy = new Map(snap.coreRuns.map((c) => [`${c.boreholeCode}|${c.fromDepth.toFixed(2)}`, c]));
  const sessions = [...snap.sessions]
    .sort((a, b) => a.date.localeCompare(b.date) || a.shift.localeCompare(b.shift) || a.rigCode.localeCompare(b.rigCode))
    .map((s) => {
      const core = coreBy.get(`${s.boreholeCode}|${s.fromDepth.toFixed(2)}`);
      return row("sessions", {
        date: s.date,
        shift: s.shift === "night" ? 2 : 1,
        rigCode: s.rigCode,
        boreholeCode: s.boreholeCode,
        fromDepth: s.fromDepth,
        toDepth: s.toDepth,
        runHours: s.runHours,
        downHours: s.downHours,
        downReason: s.downReason,
        recoveryPct: core?.recoveryPct,
        rqd: core?.rqd,
      });
    });
  const soil = snap.soilLayers.map((l) => row("soil", { boreholeCode: l.boreholeCode, fromDepth: l.fromDepth, toDepth: l.toDepth, description: l.description, layerCode: l.layerCode }));
  const spt = snap.sptTests.map((t) => row("spt", { boreholeCode: t.boreholeCode, depth: t.depth, n1: t.n1, n2: t.n2, n3: t.n3, n: t.raw ?? t.n, note: t.note }));
  const core = snap.coreRuns.map((c) => row("core", { boreholeCode: c.boreholeCode, fromDepth: c.fromDepth, toDepth: c.toDepth, recoveryPct: c.recoveryPct, rqd: c.rqd }));
  return { rigs, boreholes, sessions, soil, spt, core };
}

export async function buildTestData(snap: DataSnapshot) {
  const r = sheetRows(snap);
  const deviceOf = new Map(snap.rigs.map((x) => [x.code, x.iotDeviceId]));
  const iot = [...snap.iot].sort((a, b) => a.rigCode.localeCompare(b.rigCode) || a.ts.localeCompare(b.ts));
  const toContract = (x: (typeof iot)[number]) => ({
    ts: x.ts,
    lat: x.lat,
    lon: x.lon,
    depth_m: x.depth ?? 0,
    rop_m_h: x.rop ?? 0,
    torque_knm: x.torque ?? 0,
    pressure_bar: x.pressure ?? 0,
    rpm: x.rpm ?? 0,
    status: x.status ?? "idle",
  });
  const csvHeader = "device_id,rig_code,ts,lat,lon,depth_m,rop_m_h,torque_knm,pressure_bar,rpm,status";
  const csv = [csvHeader, ...iot.map((x) => [deviceOf.get(x.rigCode) ?? "", x.rigCode, ...Object.values(toContract(x))].join(","))].join("\n") + "\n";
  // One ingest payload per device: the last 12 readings (2 h) — ready for POST /api/iot/ingest.
  const payloads = Object.fromEntries(
    snap.rigs
      .filter((x) => x.iotDeviceId)
      .map((x) => [x.iotDeviceId!, { device_id: x.iotDeviceId!, readings: iot.filter((i) => i.rigCode === x.code).slice(-12).map(toContract) }])
      .filter(([, p]) => (p as { readings: unknown[] }).readings.length > 0),
  );
  // Vendor-format example (own field names + ft/psi/N·m) to demo the per-device field mapping.
  const kd01 = snap.rigs.find((x) => x.code === "KD-01");
  const vendor = kd01?.iotDeviceId
    ? {
        device_id: kd01.iotDeviceId,
        readings: iot
          .filter((i) => i.rigCode === "KD-01")
          .slice(-3)
          .map((x) => ({
            time: x.ts,
            latitude: x.lat,
            longitude: x.lon,
            bit_depth_ft: Math.round(((x.depth ?? 0) / 0.3048) * 100) / 100,
            rop_ft_h: Math.round(((x.rop ?? 0) / 0.3048) * 100) / 100,
            torque_nm: Math.round((x.torque ?? 0) * 1000),
            pump_psi: Math.round(((x.pressure ?? 0) / 0.0689475729) * 10) / 10,
            rpm: x.rpm ?? 0,
            state: x.status ?? "idle",
          })),
      }
    : null;
  const ring = [...snap.project.boundary.map((p) => [p.lon, p.lat]), [snap.project.boundary[0].lon, snap.project.boundary[0].lat]];
  const geofence = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { name: `${snap.project.name} — ranh giới dự án (geofence)`, kind: "project_boundary", buffer_m: 200, simulated: true }, geometry: { type: "Polygon", coordinates: [ring] } },
      { type: "Feature", properties: { name: "Tuyến Metro số 5 Văn Cao – Hòa Lạc (giả lập)", kind: "alignment", simulated: true }, geometry: { type: "LineString", coordinates: LINE5_ALIGNMENT.map((p) => [p.lon, p.lat]) } },
      ...snap.boreholes.filter((b) => b.lat != null).map((b) => ({ type: "Feature", properties: { kind: "borehole", code: b.code, chainage: b.chainage ?? null, design_depth_m: b.designDepth }, geometry: { type: "Point", coordinates: [b.lon, b.lat] } })),
    ],
  };
  return {
    full: await workbook(r, "Hanoi Metro L5 — demo đầy đủ: máy, hố khoan, ca khoan, địa tầng, SPT, core/RQD"),
    sessionsOnly: await workbook({ rigs: r.rigs, boreholes: r.boreholes, sessions: r.sessions }, "Báo cáo ca khoan hằng ngày (không địa tầng)"),
    csv,
    payloads,
    vendor,
    geofence,
    counts: { rigs: r.rigs.length, boreholes: r.boreholes.length, sessions: r.sessions.length, soil: r.soil.length, spt: r.spt.length, core: r.core.length, iot: iot.length },
  };
}
