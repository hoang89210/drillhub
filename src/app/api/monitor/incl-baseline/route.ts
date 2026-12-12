import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { MAX_UPLOAD_BYTES } from "@/lib/ingest/fileGuard";
import { loadWorkbook } from "@/lib/ingest/workbook";
import { parseBaselineSheet } from "@/lib/monitor/baselineExcel";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Preview only: Excel → kỳ đầu array. Does not write the database. */
export const POST = safe(async (req: Request) => {
  const session = await requirePermission("import");
  if (session instanceof Response) return session;
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "BAD_FORM", "Gửi multipart/form-data.");
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(400, "NO_FILE", "Thiếu file Excel kỳ đầu.");
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return jsonError(413, "FILE_TOO_LARGE", "File Excel phải 1 byte–4 MB.");
  const loaded = await loadWorkbook(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!loaded.ok) return jsonError(loaded.error.status, loaded.error.code, loaded.error.message);
  const rows = parseBaselineSheet(loaded.workbook.worksheets[0]);
  if (rows.length === 0) {
    return jsonError(400, "NO_BASELINE", "Không thấy cột Depth và A0/A180 hoặc Hướng A/Hướng B.");
  }
  return NextResponse.json({ ok: true, rows });
});
