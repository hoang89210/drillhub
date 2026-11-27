import ExcelJS from "exceljs";
import { addDays } from "@/lib/util/dates";
import { mulberry32, round } from "@/lib/util/random";
import { SHEETS } from "./template";

/**
 * Builds the SIMULATED sample workbook (samples/ + "Tải file mẫu"): 4 new boreholes on the
 * Line 5 depot spur (L5-BH31..34) drilled by a new rig KD-06, with sessions, soil layers,
 * SPT and core %. `withErrors` adds deliberate row errors to demo the error report.
 */
export async function buildSampleWorkbook(opts: { asOf: string; withErrors?: boolean }): Promise<Buffer> {
  const rnd = mulberry32(31);
  const wb = new ExcelJS.Workbook();
  wb.creator = "DrillHub (DỮ LIỆU GIẢ LẬP)";
  const header = (key: string) => SHEETS.find((s) => s.key === key)!;
  const addSheet = (key: string, rows: unknown[][]) => {
    const spec = header(key);
    const cols = spec.columns.filter((c) => c.key !== "legacySpt");
    const ws = wb.addWorksheet(spec.name);
    ws.addRow(cols.map((c) => c.header));
    ws.getRow(1).font = { bold: true };
    ws.columns = cols.map((c) => ({ width: Math.max(12, c.header.length + 4) }));
    for (const r of rows) ws.addRow(r);
    return ws;
  };

  addSheet("rigs", [
    ["KD-01", "XY-1A", "Cty CP Khảo sát Thăng Long (giả lập)", "DEV-KD01", "đang khoan"],
    ["KD-06", "XY-1B", "Cty CP Khảo sát Thăng Long (giả lập)", "DEV-KD06", "đang khoan"],
  ]);

  const holes = [
    { code: "L5-BH31", lat: 21.0461, lon: 105.8211, depth: 40, gw: 2.6, ch: "Km-0+350" },
    { code: "L5-BH32", lat: 21.0478, lon: 105.8232, depth: 40, gw: 3.1, ch: "Km-0+620" },
    { code: "L5-BH33", lat: 21.0494, lon: 105.8251, depth: 35, gw: 2.2, ch: "Km-0+880" },
    { code: "L5-BH34", lat: 21.0510, lon: 105.8270, depth: 35, gw: 4.0, ch: "Km-1+120" },
  ];
  const start = addDays(opts.asOf, -3);
  addSheet(
    "boreholes",
    holes.map((h, i) => [h.code, h.lon, h.lat, "WGS84", round(6 + rnd() * 1.5, 2), h.depth, addDays(start, i), addDays(start, i + 3), h.gw, h.ch, "NG"]),
  );

  const sessions: unknown[][] = [];
  const depth: Record<string, number> = {};
  for (let d = 0; d <= 3; d++) {
    const date = addDays(start, d);
    for (const shift of [1, 2]) {
      const h = holes[Math.min(d, 1)];
      const from = depth[h.code] ?? 0;
      const to = Math.min(h.depth, round(from + 7 + rnd() * 4, 1));
      if (to <= from) continue;
      const down = rnd() < 0.3 ? 1.5 : 0;
      sessions.push([date, shift, "KD-06", h.code, from, to, round(10.5 - down, 1), down, down ? "Chờ nước" : null, null, null, null]);
      depth[h.code] = to;
    }
  }
  addSheet("sessions", sessions);

  const soil: unknown[][] = [];
  const spt: unknown[][] = [];
  const layers = [
    ["Đất lấp: sét pha lẫn gạch vụn", "Đ1", 0, 1.8],
    ["Sét pha, dẻo mềm, xám nâu", "Đ2", 1.8, 5.5, 3, 6],
    ["Bùn sét pha hữu cơ, xám đen", "Đ3", 5.5, 9.5, 1, 3],
    ["Cát hạt mịn, xám vàng, bão hoà, chặt vừa", "Đ4", 9.5, 16, 10, 18],
    ["Sét dẻo cứng, nâu vàng loang lổ", "Đ5", 16, 23, 15, 24],
    ["Cát hạt trung – thô, chặt", "Đ6", 23, 32, 25, 40],
    ["Cuội sỏi lẫn cát, rất chặt", "Đ7", 32, 40, 55, 80],
  ] as Array<[string, string, number, number, number?, number?]>;
  for (const h of holes.slice(0, 2)) {
    const reached = depth[h.code] ?? 0;
    for (const l of layers) {
      if (l[2] >= reached) break;
      soil.push([h.code, l[2], Math.min(l[3], reached), l[0], l[1]]);
      const [nTop, nBot] = [l[4], l[5]];
      if (nTop != null && nBot != null) {
        for (let z = Math.ceil((l[2] + 0.5) / 2) * 2; z < Math.min(l[3], reached); z += 2) {
          let n = Math.round(nTop + (nBot - nTop) * ((z - l[2]) / (l[3] - l[2])));
          const refusal = n > 50;
          if (refusal) n = 50;
          spt.push([h.code, z, Math.round(n / 3), Math.floor(n / 2), n - Math.floor(n / 2), refusal ? "50/12cm" : n, null]);
        }
      }
    }
  }
  addSheet("soil", soil);
  addSheet("spt", spt);

  if (opts.withErrors) {
    const ws = wb.getWorksheet("DrillSessions")!;
    ws.addRow([addDays(opts.asOf, -1), 1, "KD-99", "L5-BH31", 10, 12, 8, 0, null]); // unknown rig
    ws.addRow([addDays(opts.asOf, -1), 2, "KD-06", "L5-BH31", 20, 15, 8, 0, null]); // to < from
    ws.addRow([addDays(opts.asOf, -1), 1, "KD-06", "L5-BH31", 15, 18, 30, 0, null]); // run hours > 24
    const bh = wb.getWorksheet("Boreholes")!;
    bh.addRow(["L5-BH35", 105.83, 121.05, "WGS84", 6, 40]); // lat out of range (x/y swapped)
    const sp = wb.getWorksheet("SPT")!;
    sp.addRow(["L5-BH31", 3, null, null, null, "nhiều", null]); // invalid N
  }

  // Info sheet (ignored by the importer) — labels the file as simulated.
  const info = wb.addWorksheet("README");
  info.addRow(["DỮ LIỆU GIẢ LẬP (SIMULATED DATA) — file mẫu DrillHub, không phải số liệu thực tế."]);
  info.addRow(["Dự án giả lập: Khảo sát địa chất tuyến Metro số 5 Văn Cao – Hòa Lạc, Hà Nội."]);
  info.addRow(["Cấu trúc: xem docs/EXCEL_TEMPLATE.md. Cột có * là bắt buộc. Ngày: yyyy-mm-dd hoặc dd/mm/yyyy. Ca: 1 hoặc 2."]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
