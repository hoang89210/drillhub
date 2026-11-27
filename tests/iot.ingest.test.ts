import { describe, expect, it } from "vitest";
import { MAX_READINGS, checkApiKey, parseIotBody } from "@/lib/ingest/iot";
import { qaJson } from "./helpers";

/**
 * QA fixtures/iot/cases.json run against the pure validator. Cases that need HTTP (auth, methods,
 * repeat/burst, DB verification) are checked at the route level by QA's runner; here we map the
 * contract-level ones: body status (400/413) vs 202 with per-item accepted/rejected counts.
 */
type Case = { id: string; name: string; expect_status: number[]; key: string; method: string; body: unknown; raw: string | null; file: string | null; repeat: number };
const fx = qaJson<{ device_id: string; cases: Case[] }>("iot", "cases.json");
const NOW = new Date("2026-11-27T05:00:00Z");

/** Expand the runner's generator directives (@batch:N valid readings, @big:N bytes of padding). */
function expand(raw: string): string {
  const m = /^@(batch|big):(\d+)$/.exec(raw);
  if (!m) return raw;
  const n = Number(m[2]);
  if (m[1] === "big") return JSON.stringify({ device_id: fx.device_id, readings: [], pad: "x".repeat(n) });
  const t0 = Date.parse("2026-11-27T04:00:00Z");
  const readings = Array.from({ length: n }, (_, i) => ({ ts: new Date(t0 - i * 1000).toISOString(), lat: 10.78, lon: 106.705, depth_m: 12.35, rop_m_h: 1.8, torque_knm: 420.5, pressure_bar: 85.2, rpm: 110, status: "drilling" }));
  return JSON.stringify({ device_id: fx.device_id, readings });
}

function statusFor(c: Case): number {
  const raw = c.raw != null ? expand(c.raw) : c.body === undefined ? "" : JSON.stringify(c.body);
  const r = parseIotBody(raw, NOW);
  if (!r.ok) return r.status;
  if (r.deviceId !== fx.device_id) return 400; // unknown device (route maps via rigs.iot_device_id)
  return 202;
}

describe("QA IoT contract cases (body validation)", () => {
  const bodyCases = fx.cases.filter((c) => c.method === "POST" && c.key === "valid" && !c.file && c.repeat <= 2 && !/^IOT-(A|R)/.test(c.id));
  it("has cases", () => expect(bodyCases.length).toBeGreaterThan(60));
  for (const c of bodyCases) {
    it(`${c.id} ${c.name} => ${c.expect_status.join("|")}`, () => {
      expect(c.expect_status).toContain(statusFor(c));
    });
  }
});

describe("IoT validator details", () => {
  const base = { ts: "2026-11-27T04:30:00Z", lat: 21.03, lon: 105.8, depth_m: 12.3, rop_m_h: 1.8, torque_knm: 4.2, pressure_bar: 85, rpm: 110, status: "drilling" };
  it("partial batch: 1 bad among 10 => accepted 9, rejected 1", () => {
    const readings = Array.from({ length: 10 }, (_, i) => ({ ...base, ts: new Date(Date.parse(base.ts) + i * 60_000).toISOString() }));
    (readings[3] as any).lat = "abc";
    const r = parseIotBody(JSON.stringify({ device_id: "DEV-KD01", readings }), NOW);
    expect(r.ok && r.readings.length).toBe(9);
    expect(r.ok && r.errors).toHaveLength(1);
  });
  it("max 500 readings; 501 => 413, nothing accepted", () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ ...base, ts: new Date(Date.parse(base.ts) - i * 1000).toISOString() }));
    expect(parseIotBody(JSON.stringify({ device_id: "D1", readings: mk(MAX_READINGS) }), NOW).ok).toBe(true);
    const over = parseIotBody(JSON.stringify({ device_id: "D1", readings: mk(MAX_READINGS + 1) }), NOW);
    expect(over.ok ? 202 : over.status).toBe(413);
  });
  it("+07:00 offset normalised to the same instant; no-zone ts rejected; down accepted; DRILLING rejected", () => {
    const r = parseIotBody(JSON.stringify({ device_id: "D1", readings: [{ ...base, ts: "2026-11-27T11:30:00+07:00" }, { ...base, ts: "2026-11-27T04:31:00" }, { ...base, ts: "2026-11-27T04:32:00Z", status: "down" }, { ...base, ts: "2026-11-27T04:33:00Z", status: "DRILLING" }] }), NOW);
    expect(r.ok && r.readings.map((x) => x.ts)).toEqual(["2026-11-27T04:30:00.000Z", "2026-11-27T04:32:00.000Z"]);
    expect(r.ok && r.errors.map((e) => e.field)).toEqual(["ts", "status"]);
  });
  it("extra fields are not stored (no mass assignment)", () => {
    const r = parseIotBody(JSON.stringify({ device_id: "D1", readings: [{ ...base, id: 1, rig_id: "x", created_at: "y" }] }), NOW);
    expect(r.ok && Object.keys(r.readings[0]).sort()).toEqual(["depth", "lat", "lon", "pressure", "rop", "rpm", "status", "torque", "ts"]);
  });
  it("api key: exact match only", () => {
    expect(checkApiKey("k3y-Secret", "k3y-Secret")).toBe(true);
    for (const g of [null, "", "k3y-Secret ", "K3Y-SECRET", "k3y-Sec"]) expect(checkApiKey(g, "k3y-Secret")).toBe(false);
    expect(checkApiKey("x", undefined)).toBe(false);
  });
});
