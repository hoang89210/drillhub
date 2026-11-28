import "server-only";
import { scryptSync, timingSafeEqual } from "node:crypto";
import { getPool, dataSource } from "@/lib/data";
import type { Role } from "./roles";

export interface DbUser { email: string; role: Role; displayName: string; passwordHash: string }

const verifyScrypt = (password: string, stored: string): boolean => {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  try {
    const expected = Buffer.from(hash, "base64");
    const got = scryptSync(password, Buffer.from(salt, "base64"), expected.length,
      { N: Number(n), r: Number(r), p: Number(p) });
    return got.length === expected.length && timingSafeEqual(got, expected);
  } catch {
    return false;
  }
};

/** Real accounts live in drill.app_user; demo users in code remain a local fallback. */
export async function authenticateDbUser(email: string, password: string): Promise<DbUser | null> {
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return null;
  const schema = process.env.DB_SCHEMA || "drill";
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) return null;
  const q = await getPool().query<{
    email: string; role: string; display_name: string | null; password_hash: string;
  }>(
    `select email,role,display_name,password_hash from ${schema}.app_user where lower(email)=lower($1) limit 1`,
    [email],
  );
  const row = q.rows[0];
  if (!row || !["admin", "manager", "viewer"].includes(row.role)) return null;
  if (!verifyScrypt(password, row.password_hash)) return null;
  return {
    email: row.email, role: row.role as Role,
    displayName: row.display_name || row.email, passwordHash: row.password_hash,
  };
}
