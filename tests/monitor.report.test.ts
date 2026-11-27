import { describe, expect, it } from "vitest";
import { buildReportData } from "../src/lib/report/data";
import { renderReportPdf } from "../src/lib/report/pdf";
import type { MonitorSummary } from "../src/lib/monitor/summary";

const summary: MonitorSummary = {
  points: [{
    id: "syn-point", code: "SYN-P1", typeCode: "prism", status: "active", crs: "VN-2000",
    latestDate: "2026-01-31", alertLevel: 2,
    values: [{ quantity: "vector_xy_mm", value: 12.3, unit: "mm", level: 2 }],
  }],
  series: { "syn-point": [{ date: "2026-01-01", value: 0, quantity: "vector_xy_mm" }, { date: "2026-01-31", value: 12.3, quantity: "vector_xy_mm" }] },
  thresholds: [{ typeCode: "prism", quantity: "vector_xy", unit: "mm", level1: 10, level2: 20, level3: 30 }],
  counts: { total: 1, level1: 0, level2: 1, level3: 0, openAlerts: 1 },
  latestCycle: "2026-01-31",
};

describe("T8: report assembly and PDF (SYNTHETIC)", () => {
  it("follows the I–V outline and lists every alert as a conclusion", () => {
    const report = buildReportData({
      summary,
      project: { code: "SYN", name: "Dự án mô phỏng", owner: "Chủ đầu tư mô phỏng" },
      parties: [
        { role: "TVGS", name: "TVGS mô phỏng", signOrder: 1 },
        { role: "Nhà thầu thi công", name: "CĐT mô phỏng", signOrder: 2 },
        { role: "Nhà thầu quan trắc", name: "NT mô phỏng", signOrder: 3 },
      ],
    });
    expect(report.sections.map((s) => s.title.slice(0, 1))).toEqual(["I", "I", "I", "I", "V"]);
    expect(report.sections.some((s) => s.title.includes("Đỉnh tường vây"))).toBe(true);
    expect(report.sections[3].paragraphs[0]).toMatch(/SYN-P1.*cấp 2/);
    expect(report.parties).toHaveLength(3);
  });

  it("renders a real PDF document without a headless browser", async () => {
    const pdf = await renderReportPdf(buildReportData({ summary }));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(500);
  });
});
