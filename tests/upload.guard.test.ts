import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, checkUpload } from "@/lib/ingest/fileGuard";
import { loadWorkbook, summarizeWorkbook } from "@/lib/ingest/workbook";

/** Minimal zip writer (deflate) so every fixture is synthetic and built in the test. */
function zip(entries: { name: string; data: Buffer }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const comp = deflateRawSync(e.data);
    const name = Buffer.from(e.name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(e.data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(e.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}

async function workbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("1. CHUYỂN VỊ ĐỈNH TƯỜNG VÂY");
  ws.addRow(["Điểm", "X (m)", "Y (m)", "Z (m)"]);
  ws.addRow(["NT-1", 1000.123, 2000.456, 7.5]);
  wb.addWorksheet("7.MỰC NƯỚC NGẦM").addRow(["Giếng", "Mực nước (m)"]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe("upload guard (generic import skeleton)", () => {
  it("rejects empty, oversize, legacy .xls, wrong extension, CSV/HTML renamed, zip without workbook", () => {
    expect(checkUpload("a.xlsx", new Uint8Array())?.code).toBe("EMPTY_FILE");
    expect(checkUpload("a.xlsx", new Uint8Array(MAX_UPLOAD_BYTES + 1))?.status).toBe(413);
    expect(checkUpload("a.xlsx", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))?.code).toBe("LEGACY_XLS");
    expect(checkUpload("a.pdf", zip([{ name: "x", data: Buffer.from("x") }]))?.code).toBe("BAD_EXTENSION");
    expect(checkUpload("a.xlsx", new TextEncoder().encode("a,b\n1,2\n"))?.code).toBe("NOT_XLSX");
    expect(checkUpload("a.xlsx", zip([{ name: "readme.txt", data: Buffer.from("hi") }]))?.code).toBe("NOT_XLSX");
    const truncated = zip([{ name: "[Content_Types].xml", data: Buffer.from("<x/>") }]).subarray(0, 40);
    expect(checkUpload("a.xlsx", truncated)?.code).toBe("CORRUPT_ZIP");
  });
  it("zip bomb is refused before exceljs inflates anything", () => {
    const bomb = zip([
      { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
      { name: "xl/workbook.xml", data: Buffer.from("<workbook/>") },
      { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(20 * 1024 * 1024) },
    ]);
    expect(bomb.byteLength).toBeLessThan(200_000);
    expect(checkUpload("bomb.xlsx", bomb)?.code).toBe("ZIP_BOMB");
  });
  it("a real .xlsx loads with exceljs and lists its sheets (Vietnamese names kept)", async () => {
    const r = await loadWorkbook("so-lieu.xlsx", await workbook());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(summarizeWorkbook(r.workbook)).toEqual([
      { name: "1. CHUYỂN VỊ ĐỈNH TƯỜNG VÂY", state: "visible", rowCount: 2, columnCount: 4 },
      { name: "7.MỰC NƯỚC NGẦM", state: "visible", rowCount: 1, columnCount: 2 },
    ]);
  });
});
