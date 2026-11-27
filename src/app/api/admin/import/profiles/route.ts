import { NextResponse } from "next/server";
import { NO_STORE, readJson, requireAdmin } from "@/lib/admin/guard";
import { getRepository } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";
import { validateMapping } from "@/lib/ingest/mapping";
import { newId } from "@/lib/util/id";

export const GET = safe(async () => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const repo = await getRepository();
  return NextResponse.json({ profiles: await repo.listMappingProfiles() }, { headers: NO_STORE });
});

/** POST {name, mapping} — save (upsert by name) a column-mapping profile. */
export const POST = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const body = await readJson(req);
  if (body instanceof NextResponse) return body;
  const name = typeof body.name === "string" ? body.name.normalize("NFC").trim() : "";
  if (!name || name.length > 100) return jsonError(400, "INVALID_NAME", "Tên mẫu ánh xạ 1–100 ký tự.");
  const m = validateMapping(body.mapping);
  if (!m.ok) return jsonError(400, "BAD_MAPPING", m.error);
  const repo = await getRepository();
  const now = new Date().toISOString();
  const saved = await repo.saveMappingProfile({ id: newId(), name, mapping: m.mapping, createdBy: auth.sub, createdAt: now, updatedAt: now });
  return NextResponse.json({ ok: true, profile: saved }, { headers: NO_STORE });
});

/** DELETE ?id=<uuid> */
export const DELETE = safe(async (req: Request) => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const repo = await getRepository();
  const n = await repo.deleteMappingProfile(id);
  if (!n) return jsonError(404, "NOT_FOUND", "Không tìm thấy mẫu ánh xạ.");
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
});
