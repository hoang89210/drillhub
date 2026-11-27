/**
 * Post SIMULATED IoT readings to the ingest endpoint (DECISIONS #8), e.g. against a preview:
 *   INGEST_API_KEY=... npm run simulate -- --url https://<preview>/api/iot/ingest [--device DEV-KD01] [--n 6]
 * Defaults: http://localhost:3000/api/iot/ingest, all simulated devices DEV-KD01..DEV-KD04, 6 readings each
 * (1 per minute ending now), positions along Metro Line 5. The key is read from env only (never argv).
 */
import { LINE5_ALIGNMENT } from "@/lib/sim/seed";
import { pointAlong } from "@/lib/util/geo";

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

async function main() {
  const url = arg("url", "http://localhost:3000/api/iot/ingest")!;
  const key = process.env.INGEST_API_KEY;
  if (!key) throw new Error("Set INGEST_API_KEY in the environment.");
  const n = Math.min(Number(arg("n", "6")), 500);
  const devices = arg("device") ? [arg("device")!] : ["DEV-KD01", "DEV-KD02", "DEV-KD03", "DEV-KD04"];
  const now = Date.now();
  for (const [i, device_id] of devices.entries()) {
    const { point } = pointAlong(LINE5_ALIGNMENT, 0.1 + i * 0.25);
    const readings = Array.from({ length: n }, (_, k) => ({
      ts: new Date(now - (n - 1 - k) * 60_000).toISOString(),
      lat: Number((point.lat + (Math.random() - 0.5) * 1e-4).toFixed(6)),
      lon: Number((point.lon + (Math.random() - 0.5) * 1e-4).toFixed(6)),
      depth_m: Number((10 + k * 0.05).toFixed(2)),
      rop_m_h: Number((1.5 + Math.random()).toFixed(2)),
      torque_knm: Number((3 + Math.random() * 2).toFixed(2)),
      pressure_bar: Number((40 + Math.random() * 20).toFixed(1)),
      rpm: Math.round(90 + Math.random() * 40),
      status: "drilling",
    }));
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-api-key": key }, body: JSON.stringify({ device_id, readings }) });
    console.log(device_id, res.status, await res.text());
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
