import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { MAX_UPLOAD_BYTES } from "@/lib/ingest/fileGuard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Crack/site photos: small files only, bytes stored in monitor.attachment (never in Git). */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "BAD_FORM", "Gửi multipart/form-data.");
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(400, "NO_FILE", "Thiếu file ảnh.");
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return jsonError(413, "FILE_TOO_LARGE", "File ảnh phải 1 byte–4 MB.");
  if (file.type && !ALLOWED.has(file.type)) return jsonError(415, "BAD_IMAGE", "Chỉ nhận JPG/PNG/WebP/PDF.");
  const projectId = String(form.get("projectId") ?? "");
  const instrumentId = form.get("instrumentId") ? String(form.get("instrumentId")) : null;
  const cycleId = form.get("cycleId") ? String(form.get("cycleId")) : null;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const sha = createHash("sha256").update(bytes).digest("hex");
  const kind = ["crack", "site", "other"].includes(String(form.get("kind"))) ? String(form.get("kind")) : "crack";
  // Deterministic id from project+instrument+cycle+content so re-upload is idempotent.
  // ON CONFLICT (id) — unique (project,instrument,cycle,sha) does not match when cycle_id is NULL.
  const h = createHash("sha1").update(`${projectId}:${instrumentId ?? ""}:${cycleId ?? ""}:${sha}`).digest("hex").slice(0, 32);
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  const q = await getPool().query(
    `insert into monitor.attachment
      (id,project_id,instrument_id,cycle_id,kind,filename,content_type,size_bytes,sha256,content,note,created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (id) do update set note = excluded.note, created_by = excluded.created_by
     returning id`,
    [id, projectId, instrumentId, cycleId, kind, file.name, file.type || null, bytes.byteLength, sha, bytes,
      form.get("note") ? String(form.get("note")) : null, s.sub],
  );
  return NextResponse.json({ ok: true, id: q.rows[0]?.id, sha256: sha, sizeBytes: bytes.byteLength });
});

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  const url = new URL(req.url);
  const instrumentId = url.searchParams.get("instrumentId");
  if (!instrumentId || !/^[0-9a-f-]{36}$/i.test(instrumentId)) return jsonError(400, "BAD_INSTRUMENT", "Thiếu instrumentId.");
  const q = await getPool().query(
    `select id,kind,filename,content_type,size_bytes,sha256,note,created_at
     from monitor.attachment where instrument_id=$1 order by created_at desc`, [instrumentId],
  );
  return NextResponse.json({ ok: true, attachments: q.rows });
});
