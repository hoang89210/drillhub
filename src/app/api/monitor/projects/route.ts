import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";
import { accessibleProjectIds } from "@/lib/auth/projectAccess";

export const dynamic = "force-dynamic";

export const GET = safe(async () => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const allowed = await accessibleProjectIds(s);
  const q = allowed === null
    ? await getPool().query(
      "select id,code,name,client_name,owner_name,location,crs,is_demo,created_at from monitor.project order by created_at desc",
    )
    : allowed.length === 0
      ? { rows: [] as unknown[] }
      : await getPool().query(
        "select id,code,name,client_name,owner_name,location,crs,is_demo,created_at from monitor.project where id = any($1::uuid[]) order by created_at desc",
        [allowed],
      );
  return NextResponse.json({ ok: true, projects: q.rows });
});

/** Create a new project (M2: many projects in parallel). */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("configure");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const code = String(body.code ?? "").trim();
  const name = String(body.name ?? "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(code) || !name || name.length > 300) {
    return jsonError(400, "BAD_PROJECT", "Mã dự án (chữ/số) và tên là bắt buộc.");
  }
  const id = randomUUID();
  await getPool().query(
    `insert into monitor.project (id,code,name,client_name,owner_name,location,crs,timezone,created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, code, name, body.clientName ? String(body.clientName) : null,
      body.ownerName ? String(body.ownerName) : null, body.location ? String(body.location) : null,
      body.crs ? String(body.crs) : "VN-2000", "Asia/Ho_Chi_Minh", s.sub],
  );
  await getPool().query(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'create','project',$2,null,$3,now())`,
    [s.sub, id, JSON.stringify({ code, name })],
  );
  return NextResponse.json({ ok: true, id, code });
});
