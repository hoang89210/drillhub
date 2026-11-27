import type {
  Borehole,
  CoreRun,
  DataSnapshot,
  DrillSession,
  IotReading,
  LatLon,
  Project,
  Rig,
  Site,
  SoilLayer,
  SptTest,
} from "@/lib/domain/types";
import { addDays, dateRange } from "@/lib/util/dates";
import { corridorPolygon, pointAlong } from "@/lib/util/geo";
import { mulberry32, round } from "@/lib/util/random";

/**
 * DỮ LIỆU GIẢ LẬP (SIMULATED). There is no real data yet. This generator models a
 * geotechnical survey along Hanoi Metro Line 5 (Văn Cao – Hòa Lạc): ~30 boreholes on
 * the alignment, Red River delta stratigraphy in the east, weathered sedimentary rock
 * near Hòa Lạc, shallow groundwater 2–5 m. Deterministic per (asOf, seed).
 * Shapes match the domain model, so real Excel/DB data replaces this with no UI change.
 */
export interface SeedOptions {
  asOf: string; // business date "today" (Asia/Bangkok)
  now?: Date; // wall clock used for IoT timestamps
  seed?: number;
}

/** Approximate Line 5 alignment, east → west (Văn Cao → Ngọc Khánh → Láng → ĐL Thăng Long → Hòa Lạc). */
export const LINE5_ALIGNMENT: LatLon[] = [
  { lat: 21.0432, lon: 105.8183 }, // Văn Cao
  { lat: 21.0318, lon: 105.8131 }, // Ngọc Khánh
  { lat: 21.0236, lon: 105.8085 }, // Láng
  { lat: 21.0102, lon: 105.7985 }, // Láng – Trần Duy Hưng
  { lat: 21.0067, lon: 105.7838 }, // Mễ Trì (đầu ĐL Thăng Long)
  { lat: 21.0012, lon: 105.7515 }, // An Khánh
  { lat: 20.9985, lon: 105.7012 }, // Song Phương
  { lat: 20.9975, lon: 105.6432 }, // Quốc Oai
  { lat: 21.0028, lon: 105.5912 }, // Thạch Thất
  { lat: 21.0128, lon: 105.5305 }, // Hòa Lạc
];

/** Project boundary: 800 m-wide corridor along the alignment. */
export const LINE5_BOUNDARY: LatLon[] = corridorPolygon(LINE5_ALIGNMENT, 400);

const DOWN_REASONS = ["Sửa chữa máy", "Chờ nước", "Mưa lớn", "Kẹt cần", "Chờ vật tư", "Di chuyển máy", "Vướng giải phóng mặt bằng"];

type Stratum = { desc: string; code: string; bottomFrac: number; n?: [number, number]; rock?: boolean };

/** Red River delta (đồng bằng) profile, east segment. bottomFrac = fraction of design depth. */
const DELTA: Stratum[] = [
  { desc: "Đất lấp: sét pha lẫn gạch vụn, bê tông", code: "Đ1", bottomFrac: 0.05 },
  { desc: "Sét pha, dẻo mềm, màu xám nâu", code: "Đ2", bottomFrac: 0.13, n: [3, 6] },
  { desc: "Bùn sét pha lẫn hữu cơ, xám đen", code: "Đ3", bottomFrac: 0.22, n: [1, 3] },
  { desc: "Cát hạt mịn, xám vàng, bão hoà nước, chặt vừa", code: "Đ4", bottomFrac: 0.38, n: [10, 18] },
  { desc: "Sét, dẻo cứng – nửa cứng, nâu vàng loang lổ", code: "Đ5", bottomFrac: 0.55, n: [15, 25] },
  { desc: "Cát hạt trung – thô, xám trắng, chặt", code: "Đ6", bottomFrac: 0.78, n: [25, 40] },
  { desc: "Cuội sỏi lẫn cát, rất chặt", code: "Đ7", bottomFrac: 1.2, n: [55, 80] },
];

/** Hòa Lạc highland profile (west): laterite clays over weathered siltstone/sandstone. */
const HIGHLAND: Stratum[] = [
  { desc: "Đất lấp: sét pha lẫn dăm sạn", code: "H1", bottomFrac: 0.04 },
  { desc: "Sét pha laterit, nửa cứng, nâu đỏ", code: "H2", bottomFrac: 0.2, n: [12, 20] },
  { desc: "Sét pha lẫn dăm sạn, cứng", code: "H3", bottomFrac: 0.4, n: [20, 30] },
  { desc: "Bột kết phong hoá mạnh, nứt nẻ", code: "H4", bottomFrac: 0.65, rock: true },
  { desc: "Cát kết phong hoá nhẹ, nứt nẻ ít", code: "H5", bottomFrac: 1.2, rock: true },
];

const RIG_CODES = ["KD-01", "KD-02", "KD-03", "KD-04", "KD-05"];
/** Rigs created by the demo seed — the only ones the IoT simulator may generate readings for. */
export const DEMO_RIG_CODES: ReadonlySet<string> = new Set(RIG_CODES);

function chainage(distM: number): string {
  const km = Math.floor(distM / 1000);
  const m = Math.round(distM - km * 1000);
  return `Km${km}+${String(m).padStart(3, "0")}`;
}

export function generateSnapshot(opts: SeedOptions): DataSnapshot {
  const rnd = mulberry32(opts.seed ?? 20261127);
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const now = opts.now ?? new Date(`${opts.asOf}T17:00:00+07:00`);
  const startDate = addDays(opts.asOf, -12);
  const endDate = addDays(opts.asOf, 14);

  const project: Project = {
    id: "prj-l5-demo",
    code: "HN-L5-KSĐC",
    name: "Khảo sát địa chất tuyến Metro số 5 Văn Cao – Hòa Lạc (DỮ LIỆU GIẢ LẬP)",
    client: "Tổng thầu EPC (giả lập)",
    startDate,
    endDate,
    boundary: LINE5_BOUNDARY,
    alignment: LINE5_ALIGNMENT,
    isDemo: true,
  };
  const sites: Site[] = [
    { id: "site-ug", code: "NG", name: "Đoạn ngầm Văn Cao – Ngọc Khánh – Láng" },
    { id: "site-el", code: "TC", name: "Đoạn trên cao ĐL Thăng Long – Hòa Lạc" },
  ];

  const rigs: Rig[] = [
    { code: "KD-01", supplier: "Cty CP Khảo sát Thăng Long (giả lập)", rigType: "XY-1A", iotDeviceId: "DEV-KD01", status: "drilling" },
    { code: "KD-02", supplier: "Cty CP Khảo sát Thăng Long (giả lập)", rigType: "XY-1A", iotDeviceId: "DEV-KD02", status: "drilling" },
    { code: "KD-03", supplier: "Cty TNHH Địa kỹ thuật Hồng Hà (giả lập)", rigType: "GXY-2B", iotDeviceId: "DEV-KD03", status: "drilling" },
    { code: "KD-04", supplier: "Cty TNHH Địa kỹ thuật Hồng Hà (giả lập)", rigType: "GXY-2B", iotDeviceId: "DEV-KD04", status: "drilling" },
    { code: "KD-05", supplier: "Cty CP Máy khoan Sông Đà (giả lập)", rigType: "XY-150", iotDeviceId: "DEV-KD05", status: "maintenance" },
  ];

  const N_HOLES = 30;
  const boreholes: Borehole[] = [];
  for (let i = 0; i < N_HOLES; i++) {
    const t = (i + 0.5) / N_HOLES;
    const { point, distM } = pointAlong(LINE5_ALIGNMENT, t);
    const highland = t >= 0.75;
    const offset = () => (rnd() - 0.5) * 0.0012; // ±~60 m off the centreline
    const lat = round(point.lat + offset(), 6);
    const lon = round(point.lon + offset(), 6);
    boreholes.push({
      code: `L5-BH${String(i + 1).padStart(2, "0")}`,
      siteCode: t < 0.3 ? "NG" : "TC",
      crs: "WGS84",
      x: lon,
      y: lat,
      lat,
      lon,
      elevation: round(highland ? between(12, 25) : between(5.5, 8), 1),
      designDepth: highland ? [25, 30, 35][Math.floor(rnd() * 3)] : t < 0.3 ? [55, 60, 65][Math.floor(rnd() * 3)] : [40, 45, 50][Math.floor(rnd() * 3)],
      groundwaterDepth: round(between(2, 5), 1),
      chainage: chainage(distM),
    });
  }

  // Each rig works a contiguous stretch of the alignment (KD-05 went to maintenance).
  const queues: Record<string, Borehole[]> = Object.fromEntries(RIG_CODES.map((c) => [c, [] as Borehole[]]));
  boreholes.forEach((b, i) => queues[RIG_CODES[Math.floor((i * RIG_CODES.length) / N_HOLES)]].push(b));

  // Per-hole plan: each rig's holes scheduled back-to-back across the project window (DECISIONS #6).
  const windowDays = 27;
  for (const code of RIG_CODES) {
    const q = queues[code];
    q.forEach((b, j) => {
      const span = Math.floor(windowDays / q.length);
      b.plannedStart = addDays(startDate, j * span);
      b.plannedEnd = addDays(startDate, j * span + span - 1);
    });
  }

  const sessions: DrillSession[] = [];
  const depthByHole: Record<string, number> = {};
  let sid = 0;
  for (const rig of rigs) {
    const q = queues[rig.code];
    let qi = 0;
    for (const date of dateRange(startDate, opts.asOf)) {
      if (rig.code === "KD-05" && date > addDays(opts.asOf, -7)) break;
      for (const shift of ["day", "night"] as const) {
        const hole = q[qi];
        if (!hole) break;
        const from = depthByHole[hole.code] ?? 0;
        let downHours = rnd() < 0.3 ? round(between(0.5, 3.5), 1) : 0;
        if (rig.code === "KD-03" && date === opts.asOf && shift === "day") downHours = 6.5; // demo: rig-stopped alert
        const runHours = round(Math.max(0, 10.5 - downHours - rnd()), 1);
        const hard = from > hole.designDepth * 0.75;
        const rate = hard ? 0.4 : 0.8; // m/h; slower in gravel/rock
        let to = round(from + runHours * rate * between(0.75, 1.25), 1);
        const overshoot = hole.code === "L5-BH02" ? 1.5 : 0; // demo: over design depth
        let finished = false;
        if (to >= hole.designDepth + overshoot) {
          to = hole.designDepth + overshoot;
          finished = true;
        }
        if (to <= from) continue;
        sessions.push({
          id: `ses-${++sid}`,
          date,
          shift,
          boreholeCode: hole.code,
          rigCode: rig.code,
          fromDepth: from,
          toDepth: to,
          runHours,
          downHours,
          downReason: downHours > 0 ? DOWN_REASONS[Math.floor(rnd() * DOWN_REASONS.length)] : undefined,
        });
        depthByHole[hole.code] = to;
        if (finished) qi++;
      }
    }
  }

  const soilLayers: SoilLayer[] = [];
  const sptTests: SptTest[] = [];
  const coreRuns: CoreRun[] = [];
  let tid = 0;
  let lid = 0;
  let cid = 0;
  boreholes.forEach((b, idx) => {
    const reached = depthByHole[b.code] ?? 0;
    if (reached <= 0) return;
    const profile = (idx + 0.5) / N_HOLES >= 0.75 ? HIGHLAND : DELTA;
    let top = 0;
    for (let k = 0; k < profile.length && top < reached; k++) {
      const s = profile[k];
      const bottom = Math.min(round(s.bottomFrac * b.designDepth + (k ? between(-0.5, 0.5) : 0), 1), reached);
      if (bottom <= top) continue;
      soilLayers.push({ id: `lay-${++lid}`, boreholeCode: b.code, fromDepth: top, toDepth: bottom, description: s.desc, layerCode: s.code });
      // SPT every ~2 m inside soil layers (standard practice), N trending up with depth.
      if (s.n) {
        for (let d = Math.ceil((top + 0.5) / 2) * 2; d < bottom; d += 2) {
          const frac = (d - top) / Math.max(bottom - top, 0.1);
          let n = Math.round(s.n[0] + (s.n[1] - s.n[0]) * frac + between(-1.5, 1.5));
          n = Math.max(0, n);
          let refusal = false;
          let raw: string | undefined;
          if (n > 50) {
            n = 50;
            refusal = true;
            raw = `50/${Math.round(between(8, 15))}cm`;
          }
          if (b.code === "L5-BH01" && k === 3 && d === Math.ceil((top + 0.5) / 2) * 2) n = 34; // demo: next test drops >50%
          const n2 = Math.floor(n / 2);
          sptTests.push({ id: `spt-${++tid}`, boreholeCode: b.code, depth: d, n1: Math.max(0, Math.round(n / 3)), n2, n3: n - n2, n, refusal, raw });
        }
      }
      if (s.rock) {
        for (let d = top; d < bottom - 0.2; ) {
          const len = Math.min(round(between(1.5, 3), 1), round(bottom - d, 1));
          let rec = k === 3 ? between(84, 96) : between(88, 99);
          if (b.code === "L5-BH27" && cid % 4 === 0) rec = between(55, 65); // demo: low core recovery
          coreRuns.push({
            id: `core-${++cid}`,
            boreholeCode: b.code,
            fromDepth: round(d, 1),
            toDepth: round(d + len, 1),
            recoveryPct: round(rec, 1),
            rqd: Math.round(Math.min(rec - 5, k === 3 ? between(15, 45) : between(45, 85))),
          });
          d = round(d + len, 1);
        }
      }
      top = bottom;
    }
  });

  // Simulated IoT: last 47 h every 10 min (inside the 48 h snapshot window) for drilling rigs (with a 2 h night stop ~20 h ago).
  const iot: IotReading[] = [];
  for (const rig of rigs) {
    if (rig.status !== "drilling") continue;
    const q = queues[rig.code];
    const hole = q.find((h) => (depthByHole[h.code] ?? 0) < h.designDepth) ?? q[q.length - 1];
    const silentFromMin = rig.code === "KD-04" ? 150 : 0; // demo: KD-04 IoT silent for 2.5 h
    for (let m = 47 * 60; m >= silentFromMin; m -= 10) {
      const nightStop = m >= 1200 && m < 1320;
      const ts = new Date(now.getTime() - m * 60_000);
      let lat = (hole.lat ?? hole.y) + (rnd() - 0.5) * 0.00004;
      let lon = (hole.lon ?? hole.x) + (rnd() - 0.5) * 0.00004;
      if (rig.code === "KD-02" && m <= 20) {
        // demo: KD-02 moved ~1.5 km off the corridor (geofence alert)
        lat = (hole.lat ?? hole.y) + 0.0135;
        lon = (hole.lon ?? hole.x) + 0.004;
      }
      iot.push({
        rigCode: rig.code,
        ts: ts.toISOString(),
        lat: round(lat, 6),
        lon: round(lon, 6),
        depth: round(Math.max(0, (depthByHole[hole.code] ?? 0) - m / 90), 1),
        rop: nightStop ? 0 : round(between(0.3, 1.1), 2),
        torque: round(between(1.5, 4), 2),
        pressure: round(between(20, 45), 1),
        rpm: Math.round(between(150, 400)),
        status: (rig.code === "KD-03" && m <= 150) || nightStop ? "idle" : "drilling", // demo: KD-03 stopped for 2.5 h
      });
    }
  }

  return { project, sites, rigs, boreholes, sessions, soilLayers, sptTests, coreRuns, iot };
}
