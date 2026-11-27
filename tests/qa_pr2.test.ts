import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RULES } from "@/lib/alerts/rules";
import { MemoryRepository } from "@/lib/data/memory";
import { runAlerts } from "@/lib/services";
import { generateSnapshot } from "@/lib/sim/seed";
import { simulateIotTick } from "@/lib/sim/iot";
import { clientIp, limiterKey } from "@/lib/util/ratelimit";

const NOW = new Date("2026-11-27T05:00:00Z");
const ASOF = "2026-11-27";

afterEach(() => {
  vi.unstubAllEnvs();
  (globalThis as { __drillRepo?: unknown }).__drillRepo = undefined;
});

describe("QA PR2 #1 — DATA_SOURCE=postgres never fakes success", () => {
  it("no DB => getRepository rejects with DbUnavailableError (no memory fallback)", async () => {
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", "");
    const { getRepository, DbUnavailableError } = await import("@/lib/data");
    await expect(getRepository()).rejects.toBeInstanceOf(DbUnavailableError);
  });
  it("unreachable DB => DbUnavailableError with a sanitized code", async () => {
    vi.stubEnv("DATA_SOURCE", "postgres");
    vi.stubEnv("DATABASE_URL", "postgres://u:secret-pw@127.0.0.1:1/x");
    const { getRepository } = await import("@/lib/data");
    const err = await getRepository().catch((e) => e);
    expect(err.name).toBe("DbUnavailableError");
    expect(String(err.message)).not.toContain("secret-pw");
    (globalThis as { __pgRepo?: { close(): Promise<void> } }).__pgRepo?.close();
    (globalThis as { __pgRepo?: unknown }).__pgRepo = undefined;
  });
  it("API wrapper maps it to HTTP 503 DB_NOT_READY", async () => {
    const { safe } = await import("@/lib/http");
    const { DbUnavailableError } = await import("@/lib/data");
    const res = await safe(async () => {
      throw new DbUnavailableError("timeout");
    })();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("DB_NOT_READY");
  });
  it("demo auto-seed: on for preview/local, off for Vercel production unless forced, switch DRILL_SEED_DEMO", async () => {
    const { demoSeedAllowed } = await import("@/lib/data");
    expect(demoSeedAllowed({ VERCEL_ENV: "preview" } as never)).toBe(true);
    expect(demoSeedAllowed({} as never)).toBe(true);
    expect(demoSeedAllowed({ VERCEL_ENV: "production" } as never)).toBe(false);
    expect(demoSeedAllowed({ VERCEL_ENV: "production", DRILL_SEED_DEMO: "1" } as never)).toBe(true);
    expect(demoSeedAllowed({ VERCEL_ENV: "preview", DRILL_SEED_DEMO: "0" } as never)).toBe(false);
  });
});

describe("QA PR2 #3 — simulator ticks demo rigs only", () => {
  it("an imported drilling rig with readings gets no fake readings", () => {
    const snap = generateSnapshot({ asOf: ASOF, now: NOW });
    snap.rigs.push({ code: "KD-06", supplier: "x", status: "drilling" });
    snap.iot.push({ rigCode: "KD-06", ts: new Date(NOW.getTime() - 3 * 3600_000).toISOString(), lat: 21.03, lon: 105.8, status: "drilling" });
    const later = new Date(NOW.getTime() + 2 * 3600_000);
    const fresh = simulateIotTick(snap, later);
    expect(fresh.some((r) => r.rigCode === "KD-06")).toBe(false);
    expect(fresh.some((r) => r.rigCode === "KD-01")).toBe(true);
  });
});

describe("QA PR2 #4 — disabling a rule resolves its open alerts", () => {
  it("open + ack alerts of a disabled rule are resolved (by rule_disabled); re-enable => fires again", async () => {
    const repo = new MemoryRepository(generateSnapshot({ asOf: ASOF, now: NOW }));
    const snap = await repo.getSnapshot();
    await runAlerts(repo, snap, ASOF, NOW);
    const geo = (await repo.listAlertEvents()).find((e) => e.kind === "geofence")!;
    expect(geo.status).toBe("open");
    await repo.ackAlertEvents([geo.id], "m@demo", NOW.toISOString());
    const rules = (await repo.listAlertRules()).map((r) => (r.kind === "geofence" ? { ...r, enabled: false } : r));
    await repo.saveAlertRules(rules);
    await runAlerts(repo, snap, ASOF, NOW);
    const after = (await repo.listAlertEvents()).find((e) => e.id === geo.id)!;
    expect(after.status).toBe("resolved");
    expect(after.resolvedBy).toBe("rule_disabled");
    await repo.saveAlertRules(rules.map((r) => (r.kind === "geofence" ? { ...r, enabled: true } : r)));
    const { inserted } = await runAlerts(repo, snap, ASOF, NOW);
    expect(inserted.some((e) => e.kind === "geofence")).toBe(true);
  });
});

describe("QA PR2 #5 — login limiter", () => {
  it("client IP: spoofable headers ignored off-Vercel; on Vercel the platform header is used", () => {
    const h = new Headers({ "x-vercel-forwarded-for": "1.1.1.1", "x-forwarded-for": "2.2.2.2", "x-real-ip": "3.3.3.3" });
    expect(clientIp(h, {} as never)).toBe("local");
    expect(clientIp(h, { VERCEL: "1" } as never)).toBe("1.1.1.1");
    expect(clientIp(h, { TRUST_PROXY: "1" } as never)).toBe("3.3.3.3");
  });
  it("keys are hashed (no raw email/IP stored), case-insensitive email", () => {
    expect(limiterKey("email", "Admin@Demo ")).toBe(limiterKey("email", "admin@demo"));
    expect(limiterKey("email", "admin@demo")).not.toContain("admin");
    expect(limiterKey("ip", "1.1.1.1")).not.toBe(limiterKey("email", "1.1.1.1"));
  });
  it("only failures are counted, inside the window", async () => {
    const repo = new MemoryRepository(generateSnapshot({ asOf: ASOF, now: NOW }));
    const k = limiterKey("email", "a@demo");
    for (let i = 0; i < 3; i++) await repo.recordLoginFailure(k, new Date(NOW.getTime() - i * 60_000).toISOString());
    await repo.recordLoginFailure(k, new Date(NOW.getTime() - 3600_000).toISOString());
    expect(await repo.countLoginFailures(k, new Date(NOW.getTime() - 15 * 60_000).toISOString())).toBe(3);
  });
});

describe("QA PR2 #7 — logout revocation + dry-run report", () => {
  it("revoked jti is rejected", async () => {
    const repo = new MemoryRepository(generateSnapshot({ asOf: ASOF, now: NOW }));
    expect(await repo.isSessionRevoked("abc")).toBe(false);
    await repo.revokeSession("abc", NOW.toISOString());
    expect(await repo.isSessionRevoked("abc")).toBe(true);
  });
  it("a dry-run / failed record does not mark the day as sent", async () => {
    const repo = new MemoryRepository(generateSnapshot({ asOf: ASOF, now: NOW }));
    const base = { id: "r1", date: ASOF, createdAt: NOW.toISOString(), recipients: ["x@y"], provider: "dryrun", isTest: false };
    await repo.addDailyReport({ ...base, status: "dry_run" });
    await repo.addDailyReport({ ...base, id: "r2", status: "failed" });
    await repo.addDailyReport({ ...base, id: "r3", status: "sent", isTest: true });
    expect(await repo.wasReportSent(ASOF)).toBe(false);
    await repo.addDailyReport({ ...base, id: "r4", status: "sent", provider: "resend" });
    expect(await repo.wasReportSent(ASOF)).toBe(true);
  });
});

describe("rules default list sanity", () => {
  it("8 rule kinds incl. low_rqd", () => expect(new Set(DEFAULT_RULES.map((r) => r.kind)).size).toBe(8));
});

describe("DECISIONS 12:27 — down/offline count as stopped", () => {
  it("rig_stopped fires for an offline rig stopped > N h; maintenance never", async () => {
    const { evaluateRule } = await import("@/lib/alerts/engine");
    const snap = generateSnapshot({ asOf: ASOF, now: NOW });
    snap.sessions = [];
    snap.rigs = [{ code: "KD-01", supplier: "", status: "offline" }, { code: "KD-05", supplier: "", status: "maintenance" }];
    snap.iot = ["KD-01", "KD-05"].flatMap((c) => [
      { rigCode: c, ts: new Date(NOW.getTime() - 5 * 3600_000).toISOString(), lat: 21, lon: 105.8, status: "drilling" as const },
      { rigCode: c, ts: new Date(NOW.getTime() - 4 * 3600_000).toISOString(), lat: 21, lon: 105.8, status: (c === "KD-01" ? "offline" : "maintenance") as never },
    ]);
    const rule = DEFAULT_RULES.find((r) => r.kind === "rig_stopped")!;
    const out = evaluateRule(snap, rule, { asOf: ASOF, now: NOW });
    expect(out.map((d) => d.entity)).toEqual(["rig:KD-01"]);
  });
});

describe("Lead 12:07 #7 — daily report lists open AND ack alerts with status", () => {
  it("ack alert stays in the report marked 'đã xác nhận'; resolved alert is not listed", async () => {
    const { buildDailyReport, renderReportHtml } = await import("@/lib/report/daily");
    const snap = generateSnapshot({ asOf: ASOF, now: NOW });
    const base = { ruleId: "r", kind: "geofence" as const, severity: "critical" as const, entity: "rig:KD-02", value: 1, threshold: 1, date: ASOF, createdAt: NOW.toISOString() };
    const r = buildDailyReport(snap, ASOF, [
      { ...base, id: "1", dedupeKey: "a", message: "Mở A", status: "open" },
      { ...base, id: "2", dedupeKey: "b", message: "Đã xác nhận B", status: "ack" },
      { ...base, id: "3", dedupeKey: "c", message: "Đóng C", status: "resolved" },
    ]);
    expect(r.alerts.map((a) => a.status)).toEqual(["open", "ack"]);
    const html = renderReportHtml(r, {});
    expect(html).toContain("đã xác nhận");
    expect(html).not.toContain("Đóng C");
  });
});
