import { NextResponse } from "next/server";
import { NO_STORE, requireAdmin } from "@/lib/admin/guard";
import { MAX_UPLOAD_BYTES, checkUpload } from "@/lib/ingest/fileGuard";
import { inspectWorkbook } from "@/lib/ingest/mapping";
import { SHEETS } from "@/lib/ingest/template";
import { jsonError, safe } from "@/lib/http";

export const maxDuration = 60;

/** POST multipart file=<.xlsx> — worksheets, header rows, 3 sample rows + a suggested mapping. Writes nothing. */
export const POST = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) return jsonError(413, "FILE_TOO_LARGE", `File quá lớn. Giới hạn ${MAX_UPLOAD_BYTES / 1048576} MB.`);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "BAD_FORM", "Cần multipart/form-data với trường 'file'.");
  }
  const file = form.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) return jsonError(400, "FILE_REQUIRED", "Cần 1 file trong trường 'file'.");
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  const guard = checkUpload((file as File).name || "upload.xlsx", bytes);
  if (guard) return jsonError(guard.status, guard.code, guard.message);
  const out = await inspectWorkbook(bytes);
  if ("error" in out) return jsonError(422, "UNREADABLE", out.error);
  const system = SHEETS.map((s) => ({ key: s.key, name: s.name, required: s.required, columns: s.columns.map((c) => ({ key: c.key, header: c.header, label: c.label ?? c.header, required: c.required, type: c.type })) }));
  return NextResponse.json({ ...out, system }, { headers: NO_STORE });
});
