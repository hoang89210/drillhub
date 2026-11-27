/**
 * Postgres integration tests — run only when the TEST_DATABASE_URL* variables point at DISPOSABLE
 * local databases prepared by `bash scripts/test-migrations.sh` (connected as drill_app):
 *   TEST_DATABASE_URL                 mig_a  0001→0004 + 0006
 *   TEST_DATABASE_URL_PROD_AUTH_ONLY  mig_p  prod today: schema drill = app_user, login_attempt, revoked_session only
 *   TEST_DATABASE_URL_PROD_MONITOR    mig_s  mig_p + 0006
 *   TEST_DATABASE_URL_MONITOR_ONLY    mig_c  0006 alone (no schema drill)
 *   TEST_DATABASE_URL_NO0004          mig_n  0001→0003 (auth tables missing)
 * scripts/gate.sh sets them automatically when local PG is up.
 */
import { randomBytes, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { PostgresAuthStore } from "@/lib/data/authStore";
import { pgPoolConfig } from "@/lib/data/pg";
import { MONITOR_TABLES } from "@/lib/monitor/schema";
import { assertMonitorApplied, monitorStatusFor } from "@/lib/monitor/status";

const A = process.env.TEST_DATABASE_URL;
const P = process.env.TEST_DATABASE_URL_PROD_AUTH_ONLY;
const S = process.env.TEST_DATABASE_URL_PROD_MONITOR;
const C = process.env.TEST_DATABASE_URL_MONITOR_ONLY;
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

describe.skipIf(!P)("PROD TODAY: schema drill has only app_user / login_attempt / revoked_session (no 0006)", () => {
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

  it("health/db: dbOk, auth tables present, monitor reported separately as NOT applied", async () => {
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", P!);
    const { checkDb } = await import("@/lib/data/dbcheck");
    const v = await checkDb();
    expect(v).toMatchObject({ dbOk: true, migration0004: true, migrationMonitor: false, monitorTables: 0, schemaTables: 3 });
  });

  it("monitor status: not applied => reads degrade, writes => MigrationPendingError (503)", async () => {
    const s = await monitorStatusFor(pool(P!));
    expect(s.applied).toBe(false);
    expect(s.missingTables).toHaveLength(MONITOR_TABLES.length);
    expect(() => assertMonitorApplied(s)).toThrow(expect.objectContaining({ name: "MigrationPendingError" }));
  });
});

describe.skipIf(!S)("PROD AFTER M0: auth-only drill + 0006", () => {
  it("login still works and monitor is reported applied", async () => {
    const u = testUser();
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", S!);
    vi.stubEnv("SESSION_SECRET", "s".repeat(40));
    vi.stubEnv("DEMO_USERS_JSON", u.json);
    const { POST } = await import("@/app/api/auth/login/route");
    expect((await POST(loginReq(u.email, u.password))).status).toBe(200);
    const { checkDb } = await import("@/lib/data/dbcheck");
    expect(await checkDb()).toMatchObject({ dbOk: true, migration0004: true, migrationMonitor: true, monitorTables: 12 });
    const s = await monitorStatusFor(pool(S!));
    expect(s).toMatchObject({ applied: true, instrumentTypes: 9 });
  });
});

describe.skipIf(!A)("schema monitor (0006) as drill_app", () => {
  it("drill_app can write a full chain; constraints, uniqueness and cascades hold", async () => {
    const db = pool(A!);
    const code = `IT-${randomBytes(4).toString("hex")}`;
    const p = (await db.query(`insert into monitor.project (code, name, created_by) values ($1, 'Integration', 'it@x') returning id`, [code])).rows[0].id;
    const inst = (await db.query(`insert into monitor.instrument (project_id, type_code, code, created_by) values ($1, 'inclinometer', 'INC-01', 'it@x') returning id`, [p])).rows[0].id;
    await expect(db.query(`insert into monitor.instrument (project_id, type_code, code) values ($1, 'inclinometer', 'INC-01')`, [p])).rejects.toMatchObject({ code: "23505" });
    await expect(db.query(`insert into monitor.instrument (project_id, type_code, code) values ($1, 'no_such_type', 'X')`, [p])).rejects.toMatchObject({ code: "23503" });
    await db.query(`insert into monitor.threshold_set (project_id, type_code, quantity, unit, level1, level2, level3, valid_from) values ($1, 'inclinometer', 'max_disp', 'mm', 70, 100, 140, '2026-04-22')`, [p]);
    await expect(db.query(`insert into monitor.threshold_set (project_id, type_code, quantity, unit, level1, level2, level3, valid_from) values ($1, 'inclinometer', 'max_disp', 'mm', 100, 70, 140, '2026-04-22')`, [p])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query(`insert into monitor.threshold_set (project_id, type_code, quantity, unit, level1, valid_from, valid_to) values ($1, 'inclinometer', 'max_disp', 'mm', 1, '2026-05-01', '2026-04-01')`, [p])).rejects.toMatchObject({ code: "23514" });
    const cyc = (await db.query(`insert into monitor.survey_cycle (project_id, type_code, cycle_no, label, surveyed_at, is_baseline) values ($1, 'inclinometer', 1, 'CK1', '2026-04-22T08:00:00+07:00', true) returning id`, [p])).rows[0].id;
    await db.query(`insert into monitor.reading (cycle_id, instrument_id, quantity, depth_m, direction, value, unit) values ($1, $2, 'disp_a', 0.5, 'A', 1.25, 'mm'), ($1, $2, 'disp_a', 1.0, 'A', 1.10, 'mm')`, [cyc, inst]);
    await expect(db.query(`insert into monitor.reading (cycle_id, instrument_id, quantity, depth_m, direction, value, unit) values ($1, $2, 'disp_a', 0.5, 'A', 9, 'mm')`, [cyc, inst])).rejects.toMatchObject({ code: "23505" });
    await expect(db.query(`insert into monitor.reading (cycle_id, instrument_id, quantity, unit, status) values ($1, $2, 'x', 'm', 'ok')`, [cyc, inst])).rejects.toMatchObject({ code: "23514" });
    await db.query(`insert into monitor.reading (cycle_id, instrument_id, quantity, unit, status, raw_text) values ($1, $2, 'x', 'm', 'obstructed', 'Vướng đường công vụ')`, [cyc, inst]);
    await db.query(`insert into monitor.alert_event (project_id, instrument_id, cycle_id, level, quantity, value, unit, dedupe_key) values ($1, $2, $3, 1, 'max_disp', 75, 'mm', 'k1')`, [p, inst, cyc]);
    await expect(db.query(`insert into monitor.alert_event (project_id, level, quantity, unit, dedupe_key) values ($1, 2, 'max_disp', 'mm', 'k1')`, [p])).rejects.toMatchObject({ code: "23505" });
    await db.query(`update monitor.alert_event set status = 'resolved' where project_id = $1`, [p]);
    await db.query(`insert into monitor.alert_event (project_id, level, quantity, unit, dedupe_key) values ($1, 2, 'max_disp', 'mm', 'k1')`, [p]);
    await expect(db.query(`insert into monitor.import_batch (project_id, filename, size_bytes, sha256, created_by) values ($1, 'a.xlsx', 4194305, $2, 'it@x')`, [p, "a".repeat(64)])).rejects.toMatchObject({ code: "23514" });
    await db.query(`delete from monitor.project where id = $1`, [p]);
    const left = await db.query(`select (select count(*) from monitor.instrument where project_id = $1) + (select count(*) from monitor.reading where instrument_id = $2) as n`, [p, inst]);
    expect(Number(left.rows[0].n)).toBe(0);
  });

  it("auth store live on the full DB", async () => {
    const store = new PostgresAuthStore(pool(A!));
    const k = `k-${randomBytes(6).toString("hex")}`;
    await store.recordLoginFailure(k, new Date().toISOString());
    await store.recordLoginFailure(k, new Date().toISOString());
    expect(await store.countLoginFailures(k, new Date(Date.now() - 60_000).toISOString())).toBe(2);
  });
});

describe.skipIf(!C)("0006 alone (no schema drill)", () => {
  it("monitor applied; auth store degrades (limiter off) instead of 500", async () => {
    expect((await monitorStatusFor(pool(C!))).applied).toBe(true);
    const store = new PostgresAuthStore(pool(C!));
    expect(await store.countLoginFailures("k", new Date(0).toISOString())).toBe(0);
    expect(store.missing0004).toBe(true);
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
