import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { getLiveSnapshot, getRepository } from "@/lib/data";
import { MigrationPendingError } from "@/lib/data/repository";
import { parseWorkbook } from "@/lib/ingest/excel";
import { validateMapping } from "@/lib/ingest/mapping";
import { MAX_UPLOAD_BYTES, checkUpload } from "@/lib/ingest/fileGuard";
import { jsonError, safe } from "@/lib/http";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";
import { newId } from "@/lib/util/id";

export const maxDuration = 60;

/**
 * POST multipart/form-data: file=<.xlsx>, dryRun=1 (check only, no writes) | 0 (import),
 * optional mapping=<JSON ImportMapping> (admin column-mapping step). On import the original file
 * is kept (0005 drill.import_file, ≤ 4 MB) for re-download from the history.
 * 413/415/400 for file problems, 422 when the structure is wrong (whole file rejected),
 * 200 with per-row issues otherwise (valid rows imported, DECISIONS #3).
 */
export const POST = safe(async (req: Request) => {
  const auth = await requirePermission("import");
  if (auth instanceof NextResponse) return auth;

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) {
    return jsonError(413, "FILE_TOO_LARGE", `File quá lớn. Giới hạn ${MAX_UPLOAD_BYTES / 1048576} MB.`);
  }
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return jsonError(400, "BAD_CONTENT_TYPE", "Cần gửi multipart/form-data với trường 'file'.");
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "BAD_FORM", "Không đọc được dữ liệu form.");
  }
  const files = form.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length !== 1) return jsonError(400, "FILE_REQUIRED", "Cần đúng 1 file trong trường 'file'.");
  const file = files[0];
  const dryRun = ["1", "true", "yes"].includes(String(form.get("dryRun") ?? "").toLowerCase());
  const mapping = validateMapping(form.get("mapping"));
  if (!mapping.ok) return jsonError(400, "BAD_MAPPING", mapping.error);
  const filename = (file.name || "upload.xlsx").normalize("NFC").replace(/[\\/]/g, "_").slice(0, 200);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const guard = checkUpload(filename, bytes);
  if (guard) return jsonError(guard.status, guard.code, guard.message);

  const repo = await getRepository();
  const snap = await repo.getSnapshot();
  const parsed = await parseWorkbook(bytes, {
    existingRigCodes: new Set(snap.rigs.map((r) => r.code)),
    existingHoles: new Map(snap.boreholes.map((b) => [b.code, { designDepth: b.designDepth }])),
    today: todayBangkok(),
    mapping: mapping.mapping,
  });
  const summary = {
    filename,
    dryRun,
    accepted: parsed.accepted,
    fileErrors: parsed.fileErrors,
    rowsTotal: parsed.rowsTotal,
    rowsOk: parsed.rowsOk,
    rowsError: parsed.rowsError,
    counts: parsed.counts,
    issues: parsed.issues,
    totalIssues: parsed.totalIssues,
    sheetsUsed: parsed.sheetsUsed,
    sheetsIgnored: parsed.sheetsIgnored,
  };
  if (!parsed.accepted) {
    return NextResponse.json({ ...summary, error: "STRUCTURE_INVALID", message: parsed.fileErrors.join(" ") }, { status: 422 });
  }
  const nothing = Object.values(parsed.counts).every((n) => n === 0);
  if (dryRun || nothing) {
    return NextResponse.json({ ...summary, imported: false, message: nothing ? "Không có dòng hợp lệ nào để nhập." : "Kiểm tra xong (chưa ghi dữ liệu)." });
  }
  const batchId = newId();
  const result = await repo.importBatch(parsed.batch, {
    id: batchId,
    filename,
    createdAt: new Date().toISOString(),
    uploadedBy: auth.sub,
    rowsTotal: parsed.rowsTotal,
    rowsOk: parsed.rowsOk,
    rowsError: parsed.rowsError,
    errors: parsed.issues,
  });
  // Keep the original upload for the import history (re-download). Missing 0005 => not stored, import still OK.
  let fileStored = false;
  try {
    await repo.saveImportFile(batchId, {
      filename,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes,
    });
    fileStored = true;
  } catch (e) {
    if (!(e instanceof MigrationPendingError)) throw e;
  }
  // DECISIONS #7a: evaluate alerts right after each import.
  const { snap: fresh } = await getLiveSnapshot();
  const alerts = await runAlerts(repo, fresh, todayBangkok());
  return NextResponse.json({ ...summary, imported: true, batchId, fileStored, result, newAlerts: alerts.inserted.length, message: "Đã nhập dữ liệu." });
});

export const GET = safe(async () => {
  const auth = await requirePermission("view");
  if (auth instanceof NextResponse) return auth;
  const repo = await getRepository();
  return NextResponse.json({ batches: await repo.listImportBatches(50) });
});
