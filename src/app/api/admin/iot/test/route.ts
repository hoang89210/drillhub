import { NextResponse } from "next/server";
import { NO_STORE, readJson, requireAdmin } from "@/lib/admin/guard";
import { getLiveSnapshot } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";
import { INGEST_STATUSES } from "@/lib/ingest/iot";
import { ingestIotBody } from "@/lib/ingest/iotPipeline";
import { IOT_FIELDS } from "@/lib/ingest/iotMapping";

/**
 * POST {deviceId, write?: boolean} — "Gửi bản ghi thử": builds one reading in the DEVICE's own
 * field names/units (so the mapping is exercised), at the rig's last position/status, ts = now,
 * and runs it through the real ingest pipeline. write=false (default) validates only.
 */
export const POST = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const body = await readJson(req);
  if (body instanceof NextResponse) return body;
  const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
  const write = body.write === true;
  const { snap } = await getLiveSnapshot();
  const rig = snap.rigs.find((r) => r.iotDeviceId === deviceId);
  if (!rig) return jsonError(400, "UNKNOWN_DEVICE", "Thiết bị chưa gán cho máy khoan nào — không thể gửi thử.");
  const last = snap.iot.filter((r) => r.rigCode === rig.code).sort((a, b) => b.ts.localeCompare(a.ts))[0];
  const hole = snap.boreholes[0];
  const sys: Record<string, unknown> = {
    ts: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(),
    lat: rig.lastLat ?? last?.lat ?? hole?.lat ?? 21.03,
    lon: rig.lastLon ?? last?.lon ?? hole?.lon ?? 105.78,
    depth_m: last?.depth ?? 0,
    rop_m_h: last?.rop ?? 0,
    torque_knm: last?.torque ?? 0,
    pressure_bar: last?.pressure ?? 0,
    rpm: last?.rpm ?? 0,
    status: (INGEST_STATUSES as readonly string[]).includes(rig.status) ? rig.status : "idle",
  };
  // Express the reading in the vendor's field names/units (inverse of the mapping).
  const cfg = (snap.iotDevices ?? []).find((d) => d.deviceId === deviceId);
  const vendor: Record<string, unknown> = {};
  for (const f of IOT_FIELDS) {
    const m = cfg?.fieldMap?.[f.key];
    let v = sys[f.key];
    if (m && f.numeric && typeof v === "number") v = Math.round((v / (f.units[m.unit] ?? 1)) * 1e6) / 1e6;
    vendor[m?.source ?? f.key] = v;
  }
  const payload = { device_id: deviceId, readings: [vendor] };
  const out = await ingestIotBody(JSON.stringify(payload), { kind: "admin_test", deviceId }, { dryRun: !write });
  return NextResponse.json({ ...out.body, httpStatus: out.status, payload, written: write && out.status === 202 }, { status: out.status >= 400 ? out.status : 200, headers: NO_STORE });
});
