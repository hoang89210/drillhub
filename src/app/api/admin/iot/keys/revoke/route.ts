import { NextResponse } from "next/server";
import { NO_STORE, readJson, requireAdmin } from "@/lib/admin/guard";
import { getRepository } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";

/** POST {id} — revoke a device key (takes effect on the next ingest request). */
export const POST = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const body = await readJson(req);
  if (body instanceof NextResponse) return body;
  if (typeof body.id !== "string") return jsonError(400, "ID_REQUIRED", "Cần id của khoá.");
  const repo = await getRepository();
  const n = await repo.revokeIotKey(body.id, auth.sub, new Date().toISOString());
  if (!n) return jsonError(404, "NOT_FOUND", "Không tìm thấy khoá đang hoạt động với id này.");
  return NextResponse.json({ ok: true, revoked: n }, { headers: NO_STORE });
});
