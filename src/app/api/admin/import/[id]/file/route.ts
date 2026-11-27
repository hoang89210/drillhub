import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/guard";
import { getRepository } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";

/** GET — re-download the original uploaded file of an import (0005 drill.import_file). */
export const GET = safe(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const repo = await getRepository();
  const f = await repo.getImportFile(id);
  if (!f) return jsonError(404, "NOT_FOUND", "Không có file gốc cho lần nhập này (nhập trước khi có migration 0005, hoặc id sai).");
  const ascii = f.filename.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "_") || "import.xlsx";
  return new NextResponse(Buffer.from(f.bytes), {
    headers: {
      "content-type": f.contentType,
      "content-length": String(f.bytes.byteLength),
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      "cache-control": "no-store",
      "x-content-sha256": f.sha256,
    },
  });
});
