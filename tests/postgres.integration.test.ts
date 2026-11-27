/**
 * Postgres integration tests — run only when the TEST_DATABASE_URL* variables point at DISPOSABLE
 * local databases prepared by `bash scripts/test-migrations.sh` (connected as drill_app):
 *   TEST_DATABASE_URL                 mig_a  0001→0004
 *   TEST_DATABASE_URL_PROD_AUTH_ONLY  mig_p  prod today: schema drill = app_user, login_attempt, revoked_session only
 *   TEST_DATABASE_URL_NO0004          mig_n  0001→0003 (auth tables missing)
 * scripts/gate.sh sets them automatically when local PG is up.
 */
import { randomBytes, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { PostgresAuthStore } from "@/lib/data/authStore";
import { pgPoolConfig } from "@/lib/data/pg";

const A = process.env.TEST_DATABASE_URL;
const P = process.env.TEST_DATABASE_URL_PROD_AUTH_ONLY;
const N = process.env.TEST_DATABASE_URL_NO0004;

const pools: Pool[] = [];
const pool = (url: string) => {
  const p = new Pool(pgPoolConfig({ connectionString: url, ssl: false, max: 2 }));
  pools.push(p);
  return p;
};
afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  const { resetDataLayerForTests } = await import("@/lib/data");
  await resetDataLayerForTests();
});

/** A throwaway user with a fresh random password (nothing secret is committed). */
function testUser() {
  const password = randomBytes(12).toString("base64url");
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  const email = `it-${randomBytes(5).toString("hex")}@example.invalid`;
  const user = { email, role: "admin", displayName: "IT", passwordHash: `scrypt$16384$8$1$${salt.toString("base64")}$${hash.toString("base64")}` };
  return { email, password, json: JSON.stringify([user]) };
}
const loginReq = (email: string, password: string, ip = "192.0.2.10") =>
  new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip }, body: JSON.stringify({ email, password }) });

describe.skipIf(!P)("PROD TODAY: schema drill has only app_user / login_attempt / revoked_session", () => {
  it("the DB really is in the prod state", async () => {
    const r = await pool(P!).query(`select string_agg(tablename, ',' order by tablename) as t from pg_tables where schemaname = 'drill'`);
    expect(r.rows[0].t).toBe("app_user,login_attempt,revoked_session");
  });

  it("POST /api/auth/login works: 200 + session cookie, wrong password 401 recorded, limiter 429, never 503", async () => {
    const u = testUser();
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", P!);
    vi.stubEnv("SESSION_SECRET", "s".repeat(40));
    vi.stubEnv("DEMO_USERS_JSON", u.json);
    vi.stubEnv("VERCEL", "1");
    const ip = `192.0.2.${Math.floor(Math.random() * 200) + 20}`;
    const { POST } = await import("@/app/api/auth/login/route");
    const ok = await POST(loginReq(u.email, u.password, ip));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/^dh_session=/);
    const body = await ok.json();
    expect(JSON.stringify(body)).not.toContain("scrypt");
    const before = (await pool(P!).query(`select count(*)::int as n from drill.login_attempt`)).rows[0].n;
    expect((await POST(loginReq(u.email, "wrong-password", ip))).status).toBe(401);
    const after = (await pool(P!).query(`select count(*)::int as n from drill.login_attempt`)).rows[0].n;
    expect(after - before).toBe(2); // ip key + email key
    for (let i = 0; i < 9; i++) await POST(loginReq(`probe${i}@example.invalid`, "x", ip));
    expect((await POST(loginReq(u.email, u.password, ip))).status).toBe(429);
  });

  it("logout revocation + session lookup use only drill.revoked_session", async () => {
    const store = new PostgresAuthStore(pool(P!));
    const jti = `jti-${randomBytes(9).toString("hex")}`;
    expect(await store.isSessionRevoked(jti)).toBe(false);
    await store.revokeSession(jti, new Date(Date.now() + 3600_000).toISOString());
    expect(await store.isSessionRevoked(jti)).toBe(true);
    expect(store.missing0004).toBe(false);
  });

  it("health/db: dbOk, auth tables present, 3 tables, no monitor flags", async () => {
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", P!);
    const { checkDb } = await import("@/lib/data/dbcheck");
    const v = await checkDb();
    expect(v).toMatchObject({ dbOk: true, migration0004: true, schemaTables: 3 });
    expect(Object.keys(v).some((k) => /monitor/i.test(k))).toBe(false);
  });
});

describe.skipIf(!A)("auth store on the full drill schema (0001→0004)", () => {
  it("auth store live on the full DB", async () => {
    const store = new PostgresAuthStore(pool(A!));
    const k = `k-${randomBytes(6).toString("hex")}`;
    await store.recordLoginFailure(k, new Date().toISOString());
    await store.recordLoginFailure(k, new Date().toISOString());
    expect(await store.countLoginFailures(k, new Date(Date.now() - 60_000).toISOString())).toBe(2);
  });
});

describe.skipIf(!N)("DB without 0004 (auth tables missing)", () => {
  it("login limiter / revocation degrade (no 500) and flag missing0004", async () => {
    const store = new PostgresAuthStore(pool(N!));
    expect(await store.countLoginFailures("k", new Date(0).toISOString())).toBe(0);
    await store.recordLoginFailure("k", new Date().toISOString());
    expect(await store.isSessionRevoked("j")).toBe(false);
    expect(store.missing0004).toBe(true);
  });
});
