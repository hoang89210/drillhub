import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { getRepository } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";

/** POST { ids: string[] } — acknowledge open alerts (manager/admin). Ack'd alerts stay active until resolved. */
export const POST = safe(async (req: Request) => {
  const auth = await requirePermission("resolve_alert");
  if (auth instanceof NextResponse) return auth;
  let body: { ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "BAD_JSON", "Dữ liệu gửi lên không hợp lệ.");
  }
  if (!Array.isArray(body?.ids) || body.ids.length === 0 || body.ids.length > 500 || !body.ids.every((x) => typeof x === "string" && x.length <= 100)) {
    return jsonError(400, "BAD_REQUEST", "Cần danh sách ids (1–500).");
  }
  const repo = await getRepository();
  const n = await repo.ackAlertEvents(body.ids as string[], auth.sub, new Date().toISOString());
  return NextResponse.json({ acknowledged: n });
});
