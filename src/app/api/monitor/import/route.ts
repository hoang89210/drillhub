import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { MAX_UPLOAD_BYTES } from "@/lib/ingest/fileGuard";
import { loadWorkbook, summarizeWorkbook } from "@/lib/ingest/workbook";
import { parseWorkbook } from "@/lib/ingest/parseWorkbook";
import { ImportPlanError } from "@/lib/monitor/importPlan";
import { importWorkbook } from "@/lib/monitor/server";
import { evaluateProjectAlerts } from "@/lib/monitor/alerts";
import { dataSource } from "@/lib/data";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Commit a workbook: parse → store raw + derived in one transaction → evaluate alerts. */
export const POST = safe(async (req: Request) => {
  const session = await requirePermission("import");
  if (session instanceof Response) return session;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "BAD_FORM", "Gửi multipart/form-data với trường file.");
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(400, "NO_FILE", "Thiếu file .xlsx.");
  const projectId = String(form.get("projectId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId hợp lệ.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return jsonError(413, "FILE_TOO_LARGE", "File vượt 4 MB.");
  const loaded = await loadWorkbook(file.name, bytes);
  if (!loaded.ok) return jsonError(loaded.error.status, loaded.error.code, loaded.error.message);
  const parsed = parseWorkbook(loaded.workbook);
  const content = Buffer.from(bytes);
  let summary;
  try {
    summary = await importWorkbook(parsed, {
      projectId, actor: session.sub, filename: file.name,
      sha256: createHash("sha256").update(content).digest("hex"),
      sizeBytes: content.byteLength, content,
      sheets: summarizeWorkbook(loaded.workbook),
    });
  } catch (error) {
    if (error instanceof ImportPlanError) return jsonError(422, error.code, error.message);
    throw error;
  }
  const alerts = await evaluateProjectAlerts(projectId, session.sub);
  return NextResponse.json({
    ok: true, sheets: parsed.profiles.map((p) => ({ sheet: p.sheet, typeCode: p.typeCode, rows: p.rowsTotal })),
    skipped: parsed.skipped, unmatched: parsed.unmatched, summary, alerts,
  });
});
