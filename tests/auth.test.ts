import { afterEach, describe, expect, it, vi } from "vitest";
import { can } from "@/lib/auth/roles";
import { signSession, verifySession } from "@/lib/auth/session";
import { authenticate } from "@/lib/auth/users";
import { MemoryAuthStore } from "@/lib/data/authStore";
import { emailConfig } from "@/lib/email/send";
import { LOGIN_MAX_FAILURES, clientIp, limiterKey } from "@/lib/util/ratelimit";

afterEach(async () => {
  vi.unstubAllEnvs();
  const { resetDataLayerForTests } = await import("@/lib/data");
  await resetDataLayerForTests();
});

const loginReq = (email: string, password: string, ip = "203.0.113.7") =>
  new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip },
    body: JSON.stringify({ email, password }),
  });

describe("session + users + roles", () => {
  it("session sign/verify, tamper, expiry, pre-jti cookies rejected", () => {
    const k = "s".repeat(32);
    const t = signSession({ sub: "a@demo", role: "manager", exp: Math.floor(Date.now() / 1000) + 60, jti: "jti-test-0123456789" }, k);
    expect(verifySession(t, k)?.role).toBe("manager");
    expect(verifySession(t, "x".repeat(32))).toBeNull();
    const i = t.lastIndexOf(".") + 5;
    expect(verifySession(t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1), k)).toBeNull();
    expect(verifySession(signSession({ sub: "a", role: "admin", exp: 1, jti: "jti-test-0123456789" }, k), k)).toBeNull();
    expect(verifySession(signSession({ sub: "a", role: "admin", exp: Math.floor(Date.now() / 1000) + 60 } as never, k), k)).toBeNull();
  });
  it("authenticate never returns a password hash; wrong password => null", () => {
    expect(authenticate("admin@demo", "wrong-password")).toBeNull();
    expect(authenticate("nobody@demo", "x")).toBeNull();
  });
  it("role matrix", () => {
    expect(can("viewer", "import")).toBe(false);
    expect(can("manager", "import")).toBe(true);
    expect(can("manager", "configure")).toBe(false);
    expect(can("admin", "configure")).toBe(true);
    expect(can(undefined, "view")).toBe(false);
  });
});

describe("login rate limit", () => {
  it("client IP: spoofable headers ignored off-Vercel; on Vercel the platform header is used", () => {
    const h = new Headers({ "x-vercel-forwarded-for": "1.1.1.1", "x-forwarded-for": "2.2.2.2", "x-real-ip": "3.3.3.3" });
    expect(clientIp(h, {} as never)).toBe("local");
    expect(clientIp(h, { VERCEL: "1" } as never)).toBe("1.1.1.1");
  });
  it("keys are hashed, email case-insensitive", () => {
    expect(limiterKey("email", "Admin@Demo ")).toBe(limiterKey("email", "admin@demo"));
    expect(limiterKey("email", "admin@demo")).not.toContain("admin");
  });
  it("memory store: only failures inside the window count; revocation", async () => {
    const s = new MemoryAuthStore();
    const now = Date.parse("2026-11-27T10:00:00Z");
    for (let i = 0; i < 3; i++) await s.recordLoginFailure("k", new Date(now - i * 60_000).toISOString());
    await s.recordLoginFailure("k", new Date(now - 3600_000).toISOString());
    expect(await s.countLoginFailures("k", new Date(now - 15 * 60_000).toISOString())).toBe(3);
    expect(await s.isSessionRevoked("j")).toBe(false);
    await s.revokeSession("j", new Date(now).toISOString());
    expect(await s.isSessionRevoked("j")).toBe(true);
  });
  it("login route (memory): 401 for 10 different emails from one IP, 11th => 429; other IP still 401", async () => {
    vi.stubEnv("SESSION_SECRET", "t".repeat(40));
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("DATA_SOURCE", "memory");
    const { POST } = await import("@/app/api/auth/login/route");
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) expect((await POST(loginReq(`probe${i}@example.invalid`, "wrong"))).status).toBe(401);
    const r = await POST(loginReq("probe-last@example.invalid", "wrong"));
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("900");
    expect((await POST(loginReq("probe-x@example.invalid", "wrong", "198.51.100.9"))).status).toBe(401);
  });
});

describe("DB down / not configured never fakes success", () => {
  it("DATA_SOURCE=postgres without DATABASE_URL => login 503 DB_NOT_READY", async () => {
    vi.stubEnv("SESSION_SECRET", "t".repeat(40));
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", "");
    const { POST } = await import("@/app/api/auth/login/route");
    const r = await POST(loginReq("a@example.invalid", "x"));
    expect(r.status).toBe(503);
    expect((await r.json()).error).toBe("DB_NOT_READY");
  });
  it("unreachable DB => DbUnavailableError with a sanitized code (no password in message)", async () => {
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", "postgres://u:secret-pw@127.0.0.1:1/x");
    const { getAuthStore } = await import("@/lib/data");
    const err = await (await getAuthStore()).countLoginFailures("k", new Date(0).toISOString()).catch((e) => e);
    expect(err.name).toBe("DbUnavailableError");
    expect(String(err.message)).not.toContain("secret-pw");
  });
  it("safe(): DbUnavailableError => 503 DB_NOT_READY, MigrationPendingError => 503 MIGRATION_PENDING, other => 500 generic", async () => {
    const { safe } = await import("@/lib/http");
    const { DbUnavailableError, MigrationPendingError } = await import("@/lib/data/errors");
    const r1 = await safe(async () => { throw new DbUnavailableError("timeout"); })();
    expect([r1.status, (await r1.json()).error]).toEqual([503, "DB_NOT_READY"]);
    const r2 = await safe(async () => { throw new MigrationPendingError("0006_monitor_schema"); })();
    expect([r2.status, (await r2.json()).error, r2.headers.get("retry-after")]).toEqual([503, "MIGRATION_PENDING", "300"]);
    const r3 = await safe(async () => { throw new Error("select * from secret"); })();
    const b3 = await r3.json();
    expect(r3.status).toBe(500);
    expect(JSON.stringify(b3)).not.toContain("secret");
  });
});

describe("cron skeleton + health", () => {
  it("cron ping: 503 without CRON_SECRET, 401 wrong bearer, 200 right bearer", async () => {
    const { GET } = await import("@/app/api/cron/ping/route");
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(new Request("http://x/api/cron/ping"))).status).toBe(503);
    vi.stubEnv("CRON_SECRET", "c".repeat(32));
    expect((await GET(new Request("http://x/api/cron/ping", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    expect((await GET(new Request("http://x/api/cron/ping", { headers: { authorization: `Bearer ${"c".repeat(32)}` } }))).status).toBe(200);
  });
  it("/api/health is public liveness only (no DB, no config details)", async () => {
    const { GET } = await import("@/app/api/health/route");
    const b = await (await GET()).json();
    expect(Object.keys(b).sort()).toEqual(["dataSource", "ok", "time"]);
  });
});

describe("email skeleton stays dry-run by default", () => {
  const env = { ...process.env };
  it("dry-run unless provider=resend + key + EMAIL_DRY_RUN=false", () => {
    process.env = { ...env, RESEND_API_KEY: undefined, EMAIL_DRY_RUN: undefined, EMAIL_PROVIDER: undefined };
    expect(emailConfig().mode).toBe("dryrun");
    process.env = { ...env, RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "1", EMAIL_PROVIDER: "resend" };
    expect(emailConfig().mode).toBe("dryrun");
    process.env = { ...env, RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: undefined };
    expect(emailConfig().mode).toBe("dryrun");
    process.env = { ...env, RESEND_API_KEY: "re_test", EMAIL_DRY_RUN: "false", EMAIL_PROVIDER: "resend" };
    expect(emailConfig().mode).toBe("resend");
    process.env = env;
  });
});
