import "server-only";
import { scryptSync, timingSafeEqual } from "node:crypto";
import type { Role } from "./roles";

export interface AppUser {
  email: string;
  role: Role;
  displayName: string;
  passwordHash: string; // scrypt$N$r$p$salt$hash — NEVER returned by any API/page
}

/**
 * Demo accounts (DECISIONS #1). Only scrypt hashes live here; the plaintext passwords are in
 * /workspace/secrets/drillhub-demo-accounts (chmod 600, outside the repo). DEMO_USERS_JSON
 * (same shape) overrides the list without a deploy. Real users move to drill.app_user.
 */
const BUILT_IN: AppUser[] = [
  { email: "admin@demo", role: "admin", displayName: "Demo admin", passwordHash: "scrypt$16384$8$1$AGJT0Ntu4Ea+Iw3W5154xQ==$hCMakk2hwkYzpywdGdGEYdKTsJ/RiIcXpJPOV/hd0do=" },
  { email: "manager@demo", role: "manager", displayName: "Demo manager", passwordHash: "scrypt$16384$8$1$XUoQZnVcTKgi8WQtqDpP3A==$QhFK4h7i235mGhVOiFlxJ39FWbWwT4FwPVxYpkFjT4Q=" },
  { email: "viewer@demo", role: "viewer", displayName: "Demo viewer", passwordHash: "scrypt$16384$8$1$9rbigq+wAs5MJi0AMMyUFA==$goEZwUYexkIPK6bxqoRy9/p8rMhZ1y57db4t5Xejg+0=" },
];

function users(): AppUser[] {
  const raw = process.env.DEMO_USERS_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as AppUser[];
      if (Array.isArray(parsed) && parsed.every((u) => u.email && u.role && u.passwordHash)) return parsed;
    } catch {
      // fall through to built-in list
    }
  }
  return BUILT_IN;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const got = scryptSync(password, Buffer.from(salt, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Returns the public user (no hash) when credentials match. Constant-ish time for unknown emails. */
export function authenticate(email: string, password: string): { email: string; role: Role; displayName: string } | null {
  const e = email.trim().toLowerCase();
  const u = users().find((x) => x.email.toLowerCase() === e);
  const ok = verifyPassword(password, u?.passwordHash ?? BUILT_IN[0].passwordHash) && !!u;
  if (!ok || !u) return null;
  return { email: u.email, role: u.role, displayName: u.displayName };
}
