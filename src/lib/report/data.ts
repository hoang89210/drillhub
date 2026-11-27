import type { MonitorSummary } from "@/lib/monitor/summary";

/** Report content is assembled from the SAME calculated data as the dashboard (one source). */
export interface ReportTable {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}
export interface ReportSection { title: string; paragraphs: string[]; tables: ReportTable[] }
export interface ReportData {
  project?: { code: string; name: string; client?: string; owner?: string; location?: string };
  parties: Array<{ role: string; name: string; repName?: string; repTitle?: string; signOrder: number }>;
  period: { from?: string; to?: string };
  sections: ReportSection[];
}

interface ReportInput {
  summary: MonitorSummary;
  project?: ReportData["project"];
  parties?: ReportData["parties"];
  period?: ReportData["period"];
}

const label: Record<string, string> = {
  prism: "Đỉnh tường vây", inclinometer: "Inclinometer", crane_base: "Móng cẩu tháp",
  crane_tilt: "Nghiêng thân cẩu", settlement: "Lún nền đường", crack_gauge: "Vết nứt",
  piezometer: "Mực nước ngầm", kingpost_tilt: "Nghiêng kingpost", strut: "Hệ văng chống",
  slab_crack: "Vết nứt dầm sàn",
};

export function buildReportData(input: ReportInput): ReportData {
  const { summary } = input;
  const rows = summary.points.map((p) => [
    p.code, label[p.typeCode] ?? p.typeCode, p.latestDate ?? "—",
    p.values.map((v) => `${v.quantity}=${v.value.toFixed(2)} ${v.unit}`).join("; ") || "—",
    p.alertLevel ? `Cấp ${p.alertLevel}` : "—",
  ]);
  const byType = new Map<string, typeof summary.points>();
  for (const p of summary.points) {
    const list = byType.get(p.typeCode) ?? [];
    list.push(p);
    byType.set(p.typeCode, list);
  }
  const openAlerts = summary.points.filter((p) => p.alertLevel);
  return {
    project: input.project,
    parties: (input.parties ?? []).slice().sort((a, b) => a.signOrder - b.signOrder),
    period: input.period ?? { to: summary.latestCycle },
    sections: [
      {
        title: "I. Cơ sở pháp lý và tiêu chuẩn áp dụng",
        paragraphs: [
          "Tiêu chuẩn áp dụng lấy từ danh mục `standard_ref` của dự án (mục I.2 báo cáo gốc).",
          "I.1 Mục đích quan trắc; I.2 danh mục tiêu chuẩn; I.3 nguyên nhân biến dạng — điền theo báo cáo đã duyệt của tư vấn giám sát.",
        ], tables: [],
      },
      {
        title: "II. Kết quả quan trắc",
        paragraphs: ["Bảng dưới đây sinh từ giá trị tính của chu kỳ mới nhất; mọi chênh lệch với báo cáo cũ phải được liệt kê khi đối chiếu."],
        tables: [{ title: "II.1 Tổng hợp điểm đo", columns: ["Điểm", "Hạng mục", "Ngày đo", "Giá trị mới nhất", "Cảnh báo"], rows }],
      },
      ...[...byType.entries()].map(([type, points]): ReportSection => ({
        title: `III. ${label[type] ?? type}`,
        paragraphs: [`Số điểm: ${points.length}. Dữ liệu lấy từ bảng giá trị tính (derived).`],
        tables: [{
          title: `III.${type} — chuỗi thời gian rút gọn`,
          columns: ["Điểm", "Ngày", "Đại lượng", "Giá trị"],
          rows: points.flatMap((p) => (summary.series[p.id] ?? []).slice(-3).map((s) =>
            [p.code, s.date, s.quantity, Number(s.value.toFixed(3))])),
        }],
      })),
      {
        title: "IV. Kết luận và kiến nghị",
        paragraphs: openAlerts.length
          ? openAlerts.map((p) => `${p.code} (${label[p.typeCode] ?? p.typeCode}): cảnh báo cấp ${p.alertLevel} — cần tư vấn giám sát xác nhận và áp dụng biện pháp tương ứng.`)
          : ["Không có cảnh báo đang mở tại thời điểm xuất báo cáo."],
        tables: [],
      },
      {
        title: "V. Phụ lục",
        paragraphs: [
          "V.1 Kết quả bình sai lưới độ cao: đính kèm file HHMAPS của khách (M1 chưa OCR/tự sinh).",
          "V.2 Biểu đồ lún; V.3 Hình ảnh hiện trường; V.4 Mặt bằng bố trí mốc: đính kèm file có sẵn.",
        ],
        tables: [],
      },
    ],
  };
}
