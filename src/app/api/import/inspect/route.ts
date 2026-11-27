import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { MAX_UPLOAD_BYTES } from "@/lib/ingest/fileGuard";
import { loadWorkbook, summarizeWorkbook } from "@/lib/ingest/workbook";

export const dynamic = "force-dynamic";

/**
 * Import skeleton (M0): upload a .xlsx (multipart field `file`), run the file guard + exceljs and
 * return the sheet list. Nothing is stored; the 12-sheet monitoring parser arrives in M1.
 */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) return jsonError(413, "FILE_TOO_LARGE", "File quá lớn (giới hạn 4 MB).");
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) return jsonError(415, "BAD_CONTENT_TYPE", "Gửi file dạng multipart/form-data (trường file).");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "BAD_FORM", "Không đọc được dữ liệu tải lên.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(400, "NO_FILE", "Thiếu file (trường file).");
  const r = await loadWorkbook(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!r.ok) return jsonError(r.error.status, r.error.code, r.error.message);
  return NextResponse.json({ ok: true, filename: file.name, sizeBytes: file.size, sheets: summarizeWorkbook(r.workbook), stored: false, note: "Khung nhập (M0): chưa lưu dữ liệu; parser 12 sheet làm ở M1." });
});
