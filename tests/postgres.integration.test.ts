/**
 * Postgres adapter integration test — runs only with TEST_DATABASE_URL (a DISPOSABLE database with
 * migrations 0001→0004 applied, connected as drill_app). Locally:
 *   bash scripts/test-migrations.sh   # creates mig_a (fresh 0001→0004)
 *   TEST_DATABASE_URL=postgres://drill_app:<pw>@127.0.0.1:5432/mig_a npx vitest run tests/postgres.integration.test.ts
 * It DELETES all rows in schema drill of that database.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresRepository } from "@/lib/data/postgres";
import { parseWorkbook } from "@/lib/ingest/excel";
import { runAlerts } from "@/lib/services";
import { generateSnapshot } from "@/lib/sim/seed";
import { qaExists, qaPath } from "./helpers";

const URL_ = process.env.TEST_DATABASE_URL;
const NOW = new Date();
const ASOF = new Date(NOW.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

describe.skipIf(!URL_)("PostgresRepository (live DB)", () => {
  let repo: PostgresRepository;
  const meta = (filename: string) => ({ id: "x", filename, createdAt: NOW.toISOString(), uploadedBy: "t@demo", rowsTotal: 1, rowsOk: 1, rowsError: 0, errors: [] });
  async function importFile(file: string) {
    const snap = await repo.getSnapshot();
    const parsed = await parseWorkbook(new Uint8Array(readFileSync(qaPath("excel", file))), {
      existingRigCodes: new Set(snap.rigs.map((r) => r.code)),
      existingHoles: new Map(snap.boreholes.map((b) => [b.code, { designDepth: b.designDepth }])),
      today: ASOF,
    });
    expect(parsed.accepted).toBe(true);
    return repo.importBatch(parsed.batch, meta(file));
  }

  beforeAll(async () => {
    repo = PostgresRepository.create({ connectionString: URL_!, ssl: false });
    const pool = (repo as unknown as { pool: import("pg").Pool }).pool;
    for (const t of ["alert_event", "alert_rule", "daily_report", "iot_reading", "spt", "core_recovery", "soil_layer", "drill_session", "import_batch", "borehole", "rig", "site", "report_recipient", "project", "login_attempt", "revoked_session"]) {
      await pool.query(`delete from drill.${t}`);
    }
  });
  afterAll(async () => repo?.close());

  it("empty DB => no project; seed is idempotent and only-if-empty", async () => {
    expect(await repo.hasProject()).toBe(false);
    const seed = generateSnapshot({ asOf: ASOF, now: NOW });
    const [a, b] = await Promise.all([repo.seedProject(seed, { onlyIfEmpty: true }), repo.seedProject(seed, { onlyIfEmpty: true })]);
    expect([a, b].filter(Boolean)).toHaveLength(1); // advisory lock: exactly one seeds
    const snap = await repo.getSnapshot();
    expect(snap.project.isDemo).toBe(true);
    expect(snap.boreholes).toHaveLength(30);
    expect(snap.rigs.length).toBeGreaterThanOrEqual(5);
    expect(snap.sessions.length).toBe(seed.sessions.length);
    expect(snap.sptTests.length).toBe(seed.sptTests.length);
    expect(snap.iot.length).toBe(seed.iot.length);
    expect(snap.project.boundary.length).toBeGreaterThan(3);
  });

  it.skipIf(!qaExists("excel", "valid/v01_basic.xlsx"))("import v01 then v12 (same content) => no duplicates, second run only updates", async () => {
    const first = await importFile("valid/v01_basic.xlsx");
    const n1 = (await repo.getSnapshot()).sessions.length;
    const second = await importFile("valid/v12_same_as_v01_for_idempotency.xlsx");
    const n2 = (await repo.getSnapshot()).sessions.length;
    expect(n2).toBe(n1);
    expect(second.sessions.inserted).toBe(0);
    expect(second.sessions.updated).toBe(first.sessions.inserted + first.sessions.updated);
    expect((await repo.listImportBatches()).length).toBe(2);
  });

  it.skipIf(!qaExists("excel", "valid/v13_vn2000_coords.xlsx"))("VN2000 rows stored raw, location NULL (no fabricated point)", async () => {
    await importFile("valid/v13_vn2000_coords.xlsx");
    const vn = (await repo.getSnapshot()).boreholes.filter((b) => b.crs === "VN2000");
    expect(vn.length).toBeGreaterThan(0);
    for (const b of vn) {
      expect(b.lat).toBeUndefined();
      expect(b.x).toBeGreaterThan(1000);
    }
  });

  it("failed import leaves the DB unchanged (single transaction)", async () => {
    const before = await repo.getSnapshot();
    const bad = {
      rigs: [{ code: "KD-77", supplier: "x", status: "idle" as const }],
      boreholes: [],
      sessions: [{ date: ASOF, shift: "day" as const, boreholeCode: "NO-SUCH-HOLE", rigCode: "KD-77", fromDepth: 0, toDepth: 1, runHours: 1, downHours: 0 }],
      soilLayers: [],
      sptTests: [],
      coreRuns: [],
    };
    await expect(repo.importBatch(bad, meta("bad.xlsx"))).rejects.toThrow();
    const after = await repo.getSnapshot();
    expect(after.rigs.map((r) => r.code)).toEqual(before.rigs.map((r) => r.code));
    expect((await repo.listImportBatches()).some((b) => b.filename === "bad.xlsx")).toBe(false);
  });

  it("RQD-only core rows are accepted (0004: recovery_pct nullable)", async () => {
    const hole = (await repo.getSnapshot()).boreholes[0].code;
    const r = await repo.importBatch({ rigs: [], boreholes: [], sessions: [], soilLayers: [], sptTests: [], coreRuns: [{ boreholeCode: hole, fromDepth: 77, toDepth: 78, recoveryPct: null as never, rqd: 40 }] }, meta("rqd.xlsx"));
    expect(r.coreRuns.inserted).toBe(1);
  });

  it("alerts: one active event per dedupe key; ack keeps it; resolve => fires again; disabled rule => resolved", async () => {
    const snap = await repo.getSnapshot();
    const r1 = await runAlerts(repo, snap, ASOF, NOW);
    expect(r1.inserted.length).toBeGreaterThan(0);
    const r2 = await runAlerts(repo, snap, ASOF, NOW);
    expect(r2.inserted).toHaveLength(0);
    const geo = (await repo.listAlertEvents()).find((e) => e.kind === "geofence" && e.status === "open")!;
    expect(geo).toBeTruthy();
    expect(await repo.ackAlertEvents([geo.id], "m@demo", NOW.toISOString())).toBe(1);
    expect((await runAlerts(repo, snap, ASOF, NOW)).inserted).toHaveLength(0);
    expect(await repo.resolveAlertEvents([geo.id], "m@demo", NOW.toISOString())).toBe(1);
    const again = await runAlerts(repo, snap, ASOF, NOW);
    expect(again.inserted.map((e) => e.dedupeKey)).toContain(geo.dedupeKey);
    const rules = (await repo.listAlertRules()).map((r) => (r.kind === "geofence" ? { ...r, enabled: false } : r));
    await repo.saveAlertRules(rules);
    await runAlerts(repo, snap, ASOF, NOW);
    const active = (await repo.listAlertEvents()).filter((e) => e.kind === "geofence" && e.status !== "resolved");
    expect(active).toHaveLength(0);
    expect((await repo.listAlertEvents()).find((e) => e.kind === "geofence" && e.resolvedBy === "rule_disabled")).toBeTruthy();
  });

  it("IoT: duplicate (rig, ts) keeps the first; rig position never moves back in time", async () => {
    const t1 = new Date(NOW.getTime() + 60_000).toISOString();
    const t0 = new Date(NOW.getTime() - 3600_000 * 30).toISOString();
    const flags = await repo.addIotReadings([
      { rigCode: "KD-01", ts: t1, lat: 21.031, lon: 105.81, depth: 5, status: "down" },
      { rigCode: "KD-01", ts: t1, lat: 21.5, lon: 105.5, depth: 9, status: "drilling" },
    ]);
    expect(flags).toEqual([true, false]);
    await repo.addIotReadings([{ rigCode: "KD-01", ts: t0, lat: 20, lon: 104, status: "offline" }]);
    const rig = (await repo.getSnapshot()).rigs.find((r) => r.code === "KD-01")!;
    expect(rig.status).toBe("down");
    expect(rig.lastLat).toBeCloseTo(21.031, 5);
  });

  it("login failures + session revocation + dry-run report do not mark the day sent", async () => {
    await repo.recordLoginFailure("k1", NOW.toISOString());
    await repo.recordLoginFailure("k1", NOW.toISOString());
    expect(await repo.countLoginFailures("k1", new Date(NOW.getTime() - 60_000).toISOString())).toBe(2);
    await repo.revokeSession("jti-abcdefghijklmnop", new Date(NOW.getTime() + 3600_000).toISOString());
    expect(await repo.isSessionRevoked("jti-abcdefghijklmnop")).toBe(true);
    expect(await repo.isSessionRevoked("jti-other")).toBe(false);
    const rec = { id: crypto.randomUUID(), date: ASOF, createdAt: NOW.toISOString(), recipients: ["a@b"], provider: "dryrun", isTest: false };
    await repo.addDailyReport({ ...rec, status: "dry_run" });
    expect(await repo.wasReportSent(ASOF)).toBe(false);
    await repo.addDailyReport({ ...rec, id: crypto.randomUUID(), status: "sent", provider: "resend" });
    expect(await repo.wasReportSent(ASOF)).toBe(true);
    expect((await repo.listDailyReports()).length).toBe(2);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL_NO0004)("PostgresRepository on a DB without 0004", () => {
  it("login limiter / revocation degrade (no 500) and flag missing0004", async () => {
    const repo = PostgresRepository.create({ connectionString: process.env.TEST_DATABASE_URL_NO0004!, ssl: false });
    expect(await repo.countLoginFailures("k", new Date(0).toISOString())).toBe(0);
    await repo.recordLoginFailure("k", new Date().toISOString());
    expect(await repo.isSessionRevoked("j")).toBe(false);
    expect(repo.missing0004).toBe(true);
    await repo.close();
  });
});

describe.skipIf(!URL_)("PostgresRepository — admin data sources (0005)", () => {
  it("device config, device keys (hash only), mapping profiles, stored import file", async () => {
    const { generateDeviceKey } = await import("@/lib/ingest/deviceKeys");
    const repo = PostgresRepository.create({ connectionString: URL_!, ssl: false });
    if (!(await repo.hasProject())) await repo.seedProject(generateSnapshot({ asOf: ASOF, now: NOW }), { onlyIfEmpty: true });
    expect(await repo.hasDataSourceTables()).toBe(true);
    await repo.saveIotDevice({ deviceId: "DEV-T1", kind: "gateway", label: "gw", silenceMinutes: 7, fieldMap: { depth_m: { source: "d_ft", unit: "ft" } }, updatedBy: "admin@demo" });
    await repo.saveIotDevice({ deviceId: "DEV-T1", kind: "gateway", label: "gw2", silenceMinutes: 9, fieldMap: {}, updatedBy: "admin@demo" });
    const devs = await repo.listIotDevices();
    expect(devs.filter((d) => d.deviceId === "DEV-T1")).toEqual([expect.objectContaining({ label: "gw2", silenceMinutes: 9, kind: "gateway" })]);
    expect((await repo.getSnapshot()).iotDevices?.some((d) => d.deviceId === "DEV-T1")).toBe(true);

    const k = generateDeviceKey();
    const id = crypto.randomUUID();
    await repo.createIotKey({ id, deviceId: "DEV-T1", prefix: k.prefix, createdAt: new Date().toISOString(), createdBy: "admin@demo" }, k.hash);
    const pool = (repo as unknown as { pool: import("pg").Pool }).pool;
    const stored = await pool.query("select * from drill.iot_api_key where id = $1", [id]);
    expect(JSON.stringify(stored.rows)).not.toContain(k.key);
    expect(stored.rows[0].key_hash).toBe(k.hash);
    expect((await repo.findIotKeyByHash(k.hash))?.deviceId).toBe("DEV-T1");
    await repo.touchIotKey(id, new Date().toISOString());
    expect((await repo.listIotKeys()).find((x) => x.id === id)?.lastUsedAt).toBeTruthy();
    expect(await repo.revokeIotKey(id, "admin@demo", new Date().toISOString())).toBe(1);
    expect(await repo.findIotKeyByHash(k.hash)).toBeNull();

    const p = await repo.saveMappingProfile({ id: crypto.randomUUID(), name: "NT A", mapping: { sheets: { rigs: "May" } }, createdBy: "admin@demo", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const p2 = await repo.saveMappingProfile({ id: crypto.randomUUID(), name: "NT A", mapping: { sheets: { rigs: "May2" } }, createdBy: "admin@demo", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    expect(p2.id).toBe(p.id);
    expect((await repo.listMappingProfiles()).find((x) => x.id === p.id)?.mapping).toEqual({ sheets: { rigs: "May2" } });
    expect(await repo.deleteMappingProfile(p.id)).toBe(1);

    const batchId = crypto.randomUUID();
    await repo.importBatch({ rigs: [], boreholes: [], sessions: [], soilLayers: [], sptTests: [], coreRuns: [] }, { id: batchId, filename: "tệp.xlsx", createdAt: new Date().toISOString(), uploadedBy: "admin@demo", rowsTotal: 0, rowsOk: 0, rowsError: 0, errors: [] });
    const bytes = new Uint8Array([80, 75, 3, 4, 0, 255]);
    await repo.saveImportFile(batchId, { filename: "tệp.xlsx", contentType: "application/x", sizeBytes: bytes.byteLength, sha256: "a".repeat(64), bytes });
    expect(Array.from((await repo.getImportFile(batchId))!.bytes)).toEqual(Array.from(bytes));
    expect((await repo.listImportBatches()).find((b) => b.id === batchId)).toMatchObject({ hasFile: true, uploadedBy: "admin@demo" });
    await repo.close();
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL_NO0005)("PostgresRepository on a DB without 0005", () => {
  it("reads degrade to defaults, writes throw MigrationPendingError (HTTP 503), ingest key lookup = null", async () => {
    const repo = PostgresRepository.create({ connectionString: process.env.TEST_DATABASE_URL_NO0005!, ssl: false });
    if (!(await repo.hasProject())) await repo.seedProject(generateSnapshot({ asOf: ASOF, now: NOW }), { onlyIfEmpty: true });
    expect(await repo.hasDataSourceTables()).toBe(false);
    expect(await repo.listIotDevices()).toEqual([]);
    expect(await repo.listIotKeys()).toEqual([]);
    expect(await repo.listMappingProfiles()).toEqual([]);
    expect(await repo.findIotKeyByHash("0".repeat(64))).toBeNull();
    expect(await repo.getImportFile(crypto.randomUUID())).toBeNull();
    expect((await repo.getSnapshot()).iotDevices).toEqual([]);
    expect((await repo.listImportBatches()).every((b) => b.hasFile === false)).toBe(true);
    await expect(repo.saveIotDevice({ deviceId: "X", kind: "device", silenceMinutes: 15, fieldMap: {} })).rejects.toMatchObject({ name: "MigrationPendingError" });
    await expect(repo.createIotKey({ id: crypto.randomUUID(), deviceId: "X", prefix: "dhk_0", createdAt: new Date().toISOString(), createdBy: "a" }, "0".repeat(64))).rejects.toMatchObject({ name: "MigrationPendingError" });
    expect(repo.missing0005).toBe(true);
    const { safe } = await import("@/lib/http");
    const res = await safe(async () => {
      await repo.saveMappingProfile({ id: crypto.randomUUID(), name: "x", mapping: {}, createdBy: "a", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
      return new Response("unreachable");
    })();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("MIGRATION_PENDING");
    await repo.close();
  });
});
