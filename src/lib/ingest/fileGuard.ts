/**
 * Cheap pre-parse checks for uploaded workbooks: extension, size, magic bytes and the zip
 * central directory (to refuse zip bombs before ExcelJS inflates anything).
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // Vercel functions cap request bodies at 4.5 MB
export const MAX_UNCOMPRESSED_BYTES = 80 * 1024 * 1024;
export const MAX_ENTRY_RATIO = 200; // uncompressed/compressed for any single large entry

export interface GuardError {
  status: 400 | 413 | 415;
  code: string;
  message: string;
}

export function checkUpload(filename: string, bytes: Uint8Array): GuardError | null {
  const name = (filename || "").trim().toLowerCase();
  if (bytes.byteLength === 0) return { status: 400, code: "EMPTY_FILE", message: "File rỗng (0 byte)." };
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return { status: 413, code: "FILE_TOO_LARGE", message: `File quá lớn (${(bytes.byteLength / 1048576).toFixed(1)} MB). Giới hạn ${MAX_UPLOAD_BYTES / 1048576} MB — hãy tách file theo tuần/tháng.` };
  }
  const isOle = bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  if (isOle || name.endsWith(".xls")) {
    return { status: 415, code: "LEGACY_XLS", message: "Chỉ hỗ trợ .xlsx (không hỗ trợ .xls đời cũ hoặc file .xlsx có đặt mật khẩu). Hãy mở bằng Excel và lưu lại dạng .xlsx." };
  }
  if (!name.endsWith(".xlsx")) {
    return { status: 415, code: "BAD_EXTENSION", message: "Chỉ chấp nhận file có đuôi .xlsx." };
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)) {
    return { status: 415, code: "NOT_XLSX", message: "File không phải .xlsx hợp lệ (có thể là CSV/HTML đổi đuôi)." };
  }
  const zip = readZipDirectory(bytes);
  if (!zip) return { status: 415, code: "CORRUPT_ZIP", message: "File .xlsx bị hỏng hoặc không đầy đủ (không đọc được cấu trúc zip)." };
  const names = new Set(zip.map((e) => e.name));
  if (!names.has("[Content_Types].xml") || !names.has("xl/workbook.xml")) {
    return { status: 415, code: "NOT_XLSX", message: "File không phải .xlsx hợp lệ (thiếu workbook)." };
  }
  let total = 0;
  for (const e of zip) {
    total += e.uncompressed;
    if (e.uncompressed > 10 * 1024 * 1024 && e.compressed > 0 && e.uncompressed / e.compressed > MAX_ENTRY_RATIO) {
      return { status: 413, code: "ZIP_BOMB", message: "File có nội dung giải nén bất thường (quá lớn so với dung lượng file). Từ chối để bảo vệ hệ thống." };
    }
  }
  if (total > MAX_UNCOMPRESSED_BYTES) {
    return { status: 413, code: "UNCOMPRESSED_TOO_LARGE", message: `Nội dung file khi giải nén quá lớn (${Math.round(total / 1048576)} MB > ${MAX_UNCOMPRESSED_BYTES / 1048576} MB).` };
  }
  return null;
}

interface ZipEntry {
  name: string;
  compressed: number;
  uncompressed: number;
}

/** Minimal central-directory reader (no inflation). Returns null when the archive is malformed. */
export function readZipDirectory(b: Uint8Array): ZipEntry[] | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const minEocd = Math.max(0, b.length - 22 - 65535);
  let eocd = -1;
  for (let i = b.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff || count === 0xffff) return null; // zip64: not expected for our sizes
  if (cdOffset + cdSize > b.length) return null;
  const out: ZipEntry[] = [];
  let p = cdOffset;
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || view.getUint32(p, true) !== 0x02014b50) return null;
    const compressed = view.getUint32(p + 20, true);
    const uncompressed = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    if (p + 46 + nameLen > b.length) return null;
    out.push({ name: dec.decode(b.subarray(p + 46, p + 46 + nameLen)), compressed, uncompressed });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
