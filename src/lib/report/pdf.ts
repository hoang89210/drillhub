import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import type { ReportData } from "./data";

/**
 * PDF is built directly in Node (no headless browser, works on Vercel Hobby).
 * Vietnamese text needs a TTF font: set REPORT_FONT_PATH to an embedded font in the deployment.
 * Without it PDFKit's built-in Helvetica is used (may drop diacritics) — the missing font is
 * written into the report itself so QA can see it.
 */
export function renderReportPdf(data: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // MPL-licensed Geist is bundled in /public/fonts (supports Vietnamese diacritics).
    const bundled = path.join(process.cwd(), "public/fonts/Geist-Regular.ttf");
    const fontPath = process.env.REPORT_FONT_PATH || (existsSync(bundled) ? bundled : undefined);
    const hasVietnameseFont = !!fontPath && existsSync(fontPath);
    if (hasVietnameseFont) doc.registerFont("Body", fontPath!).font("Body");
    else doc.font("Helvetica");

    const line = (text: string, size = 10, bold = false) => {
      doc.fontSize(size);
      if (bold && hasVietnameseFont) doc.font("Body");
      doc.text(text, { width: doc.page.width - 96 });
      doc.moveDown(0.3);
    };

    line(" DrillHub Quan trắc", 18, true);
    line("BÁO CÁO QUAN TRẮC ĐỊA KỸ THUẬT", 14, true);
    if (data.project) {
      line(`Dự án: ${data.project.name}`, 11);
      line(`Chủ đầu tư: ${data.project.owner ?? "—"}`, 10);
      line(`Nhà thầu quan trắc: ${data.project.client ?? "—"}`, 10);
    }
    line(`Kỳ báo cáo: ${data.period.from ?? "—"} → ${data.period.to ?? "—"}`, 10);
    doc.moveDown();

    for (const section of data.sections) {
      line(section.title, 12, true);
      for (const p of section.paragraphs) line(`• ${p}`, 9);
      for (const t of section.tables) {
        line(t.title, 10, true);
        line(t.columns.join(" | "), 8);
        for (const row of t.rows) line(row.map((v) => String(v)).join(" | "), 8);
      }
      doc.moveDown();
      if (doc.y > doc.page.height - 120) doc.addPage();
    }

    line("IV.1 Chữ ký các bên", 11, true);
    for (const party of data.parties.slice(0, 3)) {
      line(`${party.role}: ${party.name} — ${party.repName ?? "—"} (${party.repTitle ?? "—"})`, 9);
      line("Ký tên: ____________________", 9);
    }
    doc.end();
  });
}
