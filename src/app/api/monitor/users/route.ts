import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

const hash = (password: string) => {
  const salt = randomBytes(16);
  const h = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return ["scrypt", 16384, 8, 1, salt.toString("base64"), h.toString("base64")].join("$");
};

/** Create a real account in drill.app_user (admin only). Password is never stored in plaintext. */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("configure");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const role = String(body.role ?? "viewer");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || !["admin", "manager", "viewer"].includes(role)) {
    return jsonError(400, "BAD_USER", "Email/password (≥8 ký tự)/role không hợp lệ.");
  }
  const schema = process.env.DB_SCHEMA || "drill";
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) return jsonError(400, "BAD_SCHEMA", "DB_SCHEMA không hợp lệ.");
  const id = randomUUID();
  await getPool().query(
    `insert into ${schema}.app_user (id,email,display_name,password_hash,role,created_at)
     values ($1,$2,$3,$4,$5,now())`,
    [id, email, body.displayName ? String(body.displayName) : email, hash(password), role],
  );
  await getPool().query(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'create','app_user',$2,null,$3,now())`,
    [s.sub, email, JSON.stringify({ role })],
  );
  return NextResponse.json({ ok: true, email, role });
});
