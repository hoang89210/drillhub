import { Pool, type PoolClient } from "pg";
import { DEFAULT_RULES } from "@/lib/alerts/rules";
import type {
  AlertEvent,
  AlertKind,
  AlertRule,
  AlertStatus,
  Borehole,
  CoreRun,
  DailyReportRecord,
  DataSnapshot,
  DrillSession,
  ImportMappingProfile,
  IotApiKeyRecord,
  IotDeviceConfig,
  IotReading,
  LatLon,
  Project,
  Rig,
  RigStatus,
  Severity,
  SoilLayer,
  SptTest,
  StoredImportFile,
} from "@/lib/domain/types";
import { LINE5_ALIGNMENT } from "@/lib/sim/seed";
import { type DrillRepository, type ImportBatch, type ImportBatchRecord, type ImportResult, MigrationPendingError } from "./repository";

/**
 * Postgres adapter for schema `drill` (Supabase, migrations 0001 → 0003). Server-only.
 * - Connects as drill_app through the Supavisor transaction pooler (DATABASE_URL): no named
 *   prepared statements, no session state (search_path comes from the drill_app role).
 * - Tables are schema-qualified with DB_SCHEMA (default "drill"); PostGIS functions are resolved
 *   through the role's search_path (drill, extensions).
 * - One project per deployment: DRILL_PROJECT_CODE, else the most recently created project.
 */
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

export interface PgOptions {
  connectionString: string;
  schema?: string;
  projectCode?: string;
  /** Force TLS off (local tests). Default: TLS unless host is localhost / unix socket. */
  ssl?: boolean;
  max?: number;
}

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const numOrU = (v: unknown): number | undefined => (v == null ? undefined : Number(v));
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const dateStr = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  return String(v).slice(0, 10);
};
const ringFromGeoJson = (g: unknown): LatLon[] => {
  if (!g) return [];
  const obj = typeof g === "string" ? JSON.parse(g) : g;
  const ring: number[][] = obj?.coordinates?.[0] ?? [];
  const pts = ring.map(([lon, lat]) => ({ lon, lat }));
  if (pts.length > 1 && pts[0].lon === pts[pts.length - 1].lon && pts[0].lat === pts[pts.length - 1].lat) pts.pop();
  return pts;
};
const polygonWkt = (ring: LatLon[]): string | null => {
  if (ring.length < 3) return null;
  const pts = [...ring, ring[0]].map((p) => `${p.lon} ${p.lat}`).join(", ");
  return `SRID=4326;POLYGON((${pts}))`;
};

export function pgPoolConfig(opts: PgOptions) {
  // Supabase pooler certs are not in Node's default store and pg treats sslmode=require as
  // verify-full -> strip sslmode from the URL and use TLS without CA pinning (still encrypted).
  const url = new URL(opts.connectionString);
  url.searchParams.delete("sslmode");
  url.searchParams.delete("pgbouncer");
  const local = ["localhost", "127.0.0.1", ""].includes(url.hostname) || url.searchParams.has("host");
  const ssl = opts.ssl ?? !local;
  return {
    connectionString: url.toString(),
    ssl: ssl ? { rejectUnauthorized: false } : undefined,
    max: opts.max ?? 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 20_000,
    application_name: "drillhub",
  };
}

export class PostgresRepository implements DrillRepository {
  readonly kind = "postgres" as const;
  private readonly s: string;
  private projectId: string | null = null;
  /** Set when 0004's auth tables are missing (shared DB not migrated yet) — see auth(). */
  missing0004 = false;
  /** Set when 0005's data-source tables are missing — see ds(). */
  missing0005 = false;

  constructor(
    private readonly pool: Pool,
    private readonly opts: { schema?: string; projectCode?: string } = {},
  ) {
    const schema = opts.schema ?? "drill";
    if (!IDENT.test(schema)) throw new Error("DB_SCHEMA không hợp lệ");
    this.s = schema;
  }

  static create(opts: PgOptions): PostgresRepository {
    return new PostgresRepository(new Pool(pgPoolConfig(opts)), { schema: opts.schema, projectCode: opts.projectCode });
  }

  private t(name: string) {
    return `${this.s}.${name}`;
  }

  async close() {
    await this.pool.end();
  }

  /** Cheap connectivity + schema check (used by /api/health). */
  async ping(): Promise<{ ok: true; projects: number }> {
    const r = await this.pool.query(`select count(*)::int as n from ${this.t("project")}`);
    return { ok: true, projects: r.rows[0].n };
  }

  async hasProject(): Promise<boolean> {
    try {
      await this.pid();
      return true;
    } catch {
      return false;
    }
  }

  private async pid(): Promise<string> {
    if (this.projectId) return this.projectId;
    const r = this.opts.projectCode
      ? await this.pool.query(`select id from ${this.t("project")} where code = $1`, [this.opts.projectCode])
      : await this.pool.query(`select id from ${this.t("project")} order by created_at desc limit 1`);
    if (!r.rows.length) throw new NoProjectError();
    this.projectId = r.rows[0].id as string;
    return this.projectId;
  }

  private async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("begin");
      const out = await fn(c);
      await c.query("commit");
      return out;
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  // ---------------------------------------------------------------- bootstrap
  /** Create the project + snapshot rows (used for the SIMULATED demo seed and tests). */
  async seedProject(snap: DataSnapshot, opts: { onlyIfEmpty?: boolean } = {}): Promise<string | null> {
    return this.tx(async (c) => {
      // Serialise concurrent cold starts; re-check inside the lock (idempotent auto-seed).
      await c.query("select pg_advisory_xact_lock(hashtext('drillhub-demo-seed'))");
      if (opts.onlyIfEmpty) {
        const n = await c.query(`select count(*)::int as n from ${this.t("project")}`);
        if (n.rows[0].n > 0) return null;
      }
      const p = snap.project;
      const ins = await c.query(
        `insert into ${this.t("project")} (code, name, epc_contractor, boundary, start_date, end_date, timezone, is_demo, planned_boreholes, planned_meters)
         values ($1,$2,$3, ST_GeomFromEWKT($4), $5, $6, 'Asia/Bangkok', $7, $8, $9)
         on conflict (code) do update set name = excluded.name returning id`,
        [p.code, p.name, p.client, polygonWkt(p.boundary), p.startDate, p.endDate, !!p.isDemo, snap.boreholes.length, snap.boreholes.reduce((a, b) => a + b.designDepth, 0)],
      );
      const projectId = ins.rows[0].id as string;
      this.projectId = projectId;
      await this.upsertAll(c, projectId, { rigs: snap.rigs, boreholes: snap.boreholes, sessions: snap.sessions, soilLayers: snap.soilLayers, sptTests: snap.sptTests, coreRuns: snap.coreRuns }, null, "seed");
      await this.insertIot(c, snap.iot, "simulator");
      await this.ensureRules(c, projectId);
      return projectId;
    });
  }

  private async ensureRules(c: PoolClient | Pool, projectId: string) {
    for (const r of DEFAULT_RULES) {
      await c.query(
        `insert into ${this.t("alert_rule")} (project_id, kind, name, enabled, severity, params)
         select $1,$2,$3,$4,$5,$6 where not exists (select 1 from ${this.t("alert_rule")} where project_id = $1 and kind = $2)`,
        [projectId, r.kind, r.name, r.enabled, r.severity, JSON.stringify(r.params)],
      );
    }
  }

  // ---------------------------------------------------------------- reads
  async getSnapshot(): Promise<DataSnapshot> {
    const [snap, iotDevices] = await Promise.all([this.getSnapshotCore(), this.listIotDevices()]);
    return { ...snap, iotDevices };
  }

  private async getSnapshotCore(): Promise<DataSnapshot> {
    const pid = await this.pid();
    const q = (sql: string, params: unknown[] = [pid]) => this.pool.query(sql, params).then((r) => r.rows as Row[]);
    const [proj, rigs, holes, sessions, soil, spt, core, iot] = await Promise.all([
      q(`select id, code, name, epc_contractor, start_date, end_date, is_demo, ST_AsGeoJSON(boundary) as boundary from ${this.t("project")} where id = $1`),
      q(`select code, supplier, coalesce(rig_type, model) as rig_type, iot_device_id, status, last_seen_at, ST_Y(last_location) as lat, ST_X(last_location) as lon
           from ${this.t("rig")} where project_id = $1 or project_id is null order by code`),
      q(`select code, crs, raw_x, raw_y, ST_Y(location) as lat, ST_X(location) as lon, ground_elevation_m, design_depth_m, planned_start, planned_end, groundwater_depth_m, chainage
           from ${this.t("borehole")} where project_id = $1 order by code`),
      q(`select s.id, s.work_date, s.ca, b.code as hole, r.code as rig, s.depth_from_m, s.depth_to_m, s.run_hours, s.stop_hours, s.stop_reason
           from ${this.t("drill_session")} s join ${this.t("borehole")} b on b.id = s.borehole_id left join ${this.t("rig")} r on r.id = s.rig_id
          where s.project_id = $1 order by s.work_date, s.ca`),
      q(`select l.id, b.code as hole, l.depth_from_m, l.depth_to_m, l.description, coalesce(l.ky_hieu_lop, l.uscs_code) as layer
           from ${this.t("soil_layer")} l join ${this.t("borehole")} b on b.id = l.borehole_id where b.project_id = $1 order by b.code, l.depth_from_m`),
      q(`select t.id, b.code as hole, t.depth_m, t.n1, t.n2, t.n3, t.n, t.refusal, t.raw, t.note
           from ${this.t("spt")} t join ${this.t("borehole")} b on b.id = t.borehole_id where b.project_id = $1 order by b.code, t.depth_m`),
      q(`select c.id, b.code as hole, c.depth_from_m, c.depth_to_m, c.recovery_pct, c.rqd_pct
           from ${this.t("core_recovery")} c join ${this.t("borehole")} b on b.id = c.borehole_id where b.project_id = $1 order by b.code, c.depth_from_m`),
      q(`select r.code as rig, i.ts, ST_Y(i.location) as lat, ST_X(i.location) as lon, i.depth_m, i.rop_m_h, i.torque_knm, i.pressure_bar, i.rpm, i.status
           from ${this.t("iot_reading")} i join ${this.t("rig")} r on r.id = i.rig_id
          where (r.project_id = $1 or r.project_id is null) and i.ts > now() - interval '48 hours' order by i.ts`),
    ]);
    if (!proj.length) throw new NoProjectError();
    const p = proj[0];
    const project: Project = {
      id: p.id,
      code: p.code,
      name: p.name,
      client: p.epc_contractor ?? "",
      startDate: dateStr(p.start_date) ?? "",
      endDate: dateStr(p.end_date) ?? "",
      boundary: ringFromGeoJson(p.boundary),
      alignment: p.is_demo && p.code.startsWith("HN-L5") ? LINE5_ALIGNMENT : undefined,
      isDemo: !!p.is_demo,
    };
    return {
      project,
      sites: [],
      rigs: rigs.map(
        (r): Rig => ({
          code: r.code,
          supplier: r.supplier ?? "",
          rigType: r.rig_type ?? undefined,
          iotDeviceId: r.iot_device_id ?? undefined,
          status: r.status as RigStatus,
          lastSeenAt: r.last_seen_at ? iso(r.last_seen_at) : undefined,
          lastLat: numOrU(r.lat),
          lastLon: numOrU(r.lon),
        }),
      ),
      boreholes: holes.map(
        (b): Borehole => ({
          code: b.code,
          crs: b.crs,
          x: b.raw_x != null ? Number(b.raw_x) : num(b.lon),
          y: b.raw_y != null ? Number(b.raw_y) : num(b.lat),
          lat: numOrU(b.lat),
          lon: numOrU(b.lon),
          elevation: numOrU(b.ground_elevation_m),
          designDepth: num(b.design_depth_m),
          plannedStart: dateStr(b.planned_start),
          plannedEnd: dateStr(b.planned_end),
          groundwaterDepth: numOrU(b.groundwater_depth_m),
          chainage: b.chainage ?? undefined,
        }),
      ),
      sessions: sessions.map(
        (s): DrillSession => ({
          id: s.id,
          date: dateStr(s.work_date)!,
          shift: Number(s.ca) === 2 ? "night" : "day",
          boreholeCode: s.hole,
          rigCode: s.rig ?? "",
          fromDepth: num(s.depth_from_m),
          toDepth: num(s.depth_to_m),
          runHours: num(s.run_hours),
          downHours: num(s.stop_hours),
          downReason: s.stop_reason ?? undefined,
        }),
      ),
      soilLayers: soil.map((l): SoilLayer => ({ id: l.id, boreholeCode: l.hole, fromDepth: num(l.depth_from_m), toDepth: num(l.depth_to_m), description: l.description, layerCode: l.layer ?? undefined })),
      sptTests: spt.map(
        (t): SptTest => ({ id: t.id, boreholeCode: t.hole, depth: num(t.depth_m), n1: t.n1, n2: t.n2, n3: t.n3, n: num(t.n), refusal: !!t.refusal, raw: t.raw ?? undefined, note: t.note ?? undefined }),
      ),
      coreRuns: core.map((c): CoreRun => ({ id: c.id, boreholeCode: c.hole, fromDepth: num(c.depth_from_m), toDepth: num(c.depth_to_m), recoveryPct: num(c.recovery_pct), rqd: c.rqd_pct == null ? null : Number(c.rqd_pct) })),
      iot: iot.map(
        (i): IotReading => ({
          rigCode: i.rig,
          ts: iso(i.ts),
          lat: num(i.lat),
          lon: num(i.lon),
          depth: numOrU(i.depth_m),
          rop: numOrU(i.rop_m_h),
          torque: numOrU(i.torque_knm),
          pressure: numOrU(i.pressure_bar),
          rpm: numOrU(i.rpm),
          status: i.status ?? undefined,
        }),
      ),
    };
  }

  // ---------------------------------------------------------------- import
  async importBatch(batch: ImportBatch, record: Omit<ImportBatchRecord, "result">): Promise<ImportResult> {
    const pid = await this.pid();
    return this.tx(async (c) => {
      const b = await c.query(
        `insert into ${this.t("import_batch")} (id, project_id, filename, kind, rows_total, rows_ok, rows_error, errors, uploaded_by, created_at)
         values (coalesce($9::uuid, gen_random_uuid()), $1,$2,'xlsx',$3,$4,$5,$6,$7,$8) returning id`,
        [pid, record.filename, record.rowsTotal, record.rowsOk, record.rowsError, JSON.stringify(record.errors.slice(0, 500)), record.uploadedBy, record.createdAt, isUuid(record.id) ? record.id : null],
      );
      const batchId = b.rows[0].id as string;
      const result = await this.upsertAll(c, pid, batch, batchId, "excel");
      await c.query(`update ${this.t("import_batch")} set result = $2 where id = $1`, [batchId, JSON.stringify(result)]);
      return result;
    });
  }

  /** Upsert by DECISIONS #4 keys. `xmax = 0` in RETURNING tells inserted vs updated. */
  private async upsertAll(c: PoolClient, pid: string, batch: ImportBatch, batchId: string | null, source: "excel" | "seed"): Promise<ImportResult> {
    const count = (rows: Row[]) => ({ inserted: rows.filter((r) => r.ins).length, updated: rows.filter((r) => !r.ins).length });
    const one = async (sql: string, params: unknown[]) => (await c.query(sql, params)).rows as Row[];
    const res: ImportResult = { rigs: { inserted: 0, updated: 0 }, boreholes: { inserted: 0, updated: 0 }, sessions: { inserted: 0, updated: 0 }, soilLayers: { inserted: 0, updated: 0 }, sptTests: { inserted: 0, updated: 0 }, coreRuns: { inserted: 0, updated: 0 } };

    const rigRows: Row[] = [];
    for (const r of batch.rigs) {
      rigRows.push(
        ...(await one(
          `insert into ${this.t("rig")} (project_id, code, supplier, rig_type, iot_device_id, status, last_seen_at, last_location)
           values ($1,$2,nullif($3,''),$4,$5,$6,$7, case when $8::float8 is null then null else ST_SetSRID(ST_MakePoint($9::float8,$8::float8),4326) end)
           on conflict (code) do update set project_id = excluded.project_id,
             supplier = coalesce(excluded.supplier, ${this.t("rig")}.supplier), rig_type = coalesce(excluded.rig_type, ${this.t("rig")}.rig_type),
             iot_device_id = coalesce(excluded.iot_device_id, ${this.t("rig")}.iot_device_id)
           returning (xmax = 0) as ins`,
          [pid, r.code, r.supplier ?? "", r.rigType ?? null, r.iotDeviceId ?? null, r.status ?? "idle", r.lastSeenAt ?? null, r.lastLat ?? null, r.lastLon ?? null],
        )),
      );
    }
    res.rigs = count(rigRows);

    const holeRows: Row[] = [];
    for (const h of batch.boreholes) {
      const wgs = h.crs !== "VN2000" && h.lat != null && h.lon != null;
      holeRows.push(
        ...(await one(
          `insert into ${this.t("borehole")} (project_id, code, location, crs, raw_x, raw_y, coord_warning, ground_elevation_m, design_depth_m, planned_start, planned_end, groundwater_depth_m, chainage)
           values ($1,$2, case when $3 then ST_SetSRID(ST_MakePoint($4::float8,$5::float8),4326) else null end, $6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           on conflict (project_id, code) do update set location = excluded.location, crs = excluded.crs, raw_x = excluded.raw_x, raw_y = excluded.raw_y,
             coord_warning = excluded.coord_warning, ground_elevation_m = coalesce(excluded.ground_elevation_m, ${this.t("borehole")}.ground_elevation_m),
             design_depth_m = excluded.design_depth_m, planned_start = coalesce(excluded.planned_start, ${this.t("borehole")}.planned_start),
             planned_end = coalesce(excluded.planned_end, ${this.t("borehole")}.planned_end),
             groundwater_depth_m = coalesce(excluded.groundwater_depth_m, ${this.t("borehole")}.groundwater_depth_m),
             chainage = coalesce(excluded.chainage, ${this.t("borehole")}.chainage)
           returning (xmax = 0) as ins`,
          [pid, h.code, wgs, h.lon ?? null, h.lat ?? null, h.crs, h.x, h.y, h.crs === "VN2000" ? "VN2000 chưa chuyển đổi" : null, h.elevation ?? null, h.designDepth, h.plannedStart ?? null, h.plannedEnd ?? null, h.groundwaterDepth ?? null, h.chainage ?? null],
        )),
      );
    }
    res.boreholes = count(holeRows);

    const holeId = new Map((await one(`select code, id from ${this.t("borehole")} where project_id = $1`, [pid])).map((r) => [r.code as string, r.id as string]));
    const rigId = new Map((await one(`select code, id from ${this.t("rig")}`, [])).map((r) => [r.code as string, r.id as string]));
    const hid = (code: string) => {
      const id = holeId.get(code);
      if (!id) throw new Error(`borehole ${code} missing`);
      return id;
    };

    const sessRows: Row[] = [];
    const sessionIdByKey = new Map<string, string>();
    for (const s of batch.sessions) {
      const core = batch.coreRuns.find((c2) => c2.boreholeCode === s.boreholeCode && c2.fromDepth === s.fromDepth && c2.toDepth === s.toDepth);
      const rows = await one(
        `insert into ${this.t("drill_session")} (project_id, borehole_id, rig_id, work_date, ca, shift, depth_from_m, depth_to_m, run_hours, stop_hours, stop_reason, source, import_batch_id, core_recovery_pct, rqd_pct)
         values ($1,$2,$3,$4,$5::smallint, case when $5::smallint = 2 then 'night' else 'day' end, $6,$7,$8,$9,$10,$11,$12,$13,$14)
         on conflict (project_id, work_date, ca, rig_id, borehole_id) do update set depth_from_m = excluded.depth_from_m, depth_to_m = excluded.depth_to_m,
           run_hours = excluded.run_hours, stop_hours = excluded.stop_hours, stop_reason = excluded.stop_reason, import_batch_id = excluded.import_batch_id,
           core_recovery_pct = excluded.core_recovery_pct, rqd_pct = excluded.rqd_pct
         returning id, (xmax = 0) as ins`,
        [pid, hid(s.boreholeCode), rigId.get(s.rigCode) ?? null, s.date, s.shift === "night" ? 2 : 1, s.fromDepth, s.toDepth, s.runHours, s.downHours, s.downReason ?? null, source, batchId, core?.recoveryPct ?? null, core?.rqd ?? null],
      );
      sessRows.push(...rows);
      sessionIdByKey.set(`${s.boreholeCode}|${s.fromDepth}|${s.toDepth}`, rows[0].id);
    }
    res.sessions = count(sessRows);

    const soilRows: Row[] = [];
    for (const l of batch.soilLayers) {
      soilRows.push(
        ...(await one(
          `insert into ${this.t("soil_layer")} (borehole_id, depth_from_m, depth_to_m, description, ky_hieu_lop, import_batch_id) values ($1,$2,$3,$4,$5,$6)
           on conflict (borehole_id, depth_from_m) do update set depth_to_m = excluded.depth_to_m, description = excluded.description, ky_hieu_lop = excluded.ky_hieu_lop, import_batch_id = excluded.import_batch_id
           returning (xmax = 0) as ins`,
          [hid(l.boreholeCode), l.fromDepth, l.toDepth, l.description, l.layerCode ?? null, batchId],
        )),
      );
    }
    res.soilLayers = count(soilRows);

    const sptRows: Row[] = [];
    for (const t of batch.sptTests) {
      sptRows.push(
        ...(await one(
          `insert into ${this.t("spt")} (borehole_id, depth_m, n1, n2, n3, n, refusal, raw, note, import_batch_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           on conflict (borehole_id, depth_m) do update set n1 = excluded.n1, n2 = excluded.n2, n3 = excluded.n3, n = excluded.n, refusal = excluded.refusal, raw = excluded.raw, note = excluded.note, import_batch_id = excluded.import_batch_id
           returning (xmax = 0) as ins`,
          [hid(t.boreholeCode), t.depth, t.n1 ?? null, t.n2 ?? null, t.n3 ?? null, t.n, t.refusal, t.raw ?? null, t.note ?? null, batchId],
        )),
      );
    }
    res.sptTests = count(sptRows);

    const coreRows: Row[] = [];
    for (const cr of batch.coreRuns) {
      coreRows.push(
        ...(await one(
          `insert into ${this.t("core_recovery")} (borehole_id, depth_from_m, depth_to_m, recovery_pct, rqd_pct, import_batch_id, drill_session_id) values ($1,$2,$3,$4,$5,$6,$7)
           on conflict (borehole_id, depth_from_m) do update set depth_to_m = excluded.depth_to_m, recovery_pct = excluded.recovery_pct, rqd_pct = excluded.rqd_pct,
             import_batch_id = excluded.import_batch_id, drill_session_id = coalesce(excluded.drill_session_id, ${this.t("core_recovery")}.drill_session_id)
           returning (xmax = 0) as ins`,
          [hid(cr.boreholeCode), cr.fromDepth, cr.toDepth, cr.recoveryPct, cr.rqd ?? null, batchId, sessionIdByKey.get(`${cr.boreholeCode}|${cr.fromDepth}|${cr.toDepth}`) ?? null],
        )),
      );
    }
    res.coreRuns = count(coreRows);
    return res;
  }

  async listImportBatches(limit = 50): Promise<ImportBatchRecord[]> {
    const pid = await this.pid();
    const r = await this.pool.query(
      `select id, filename, created_at, uploaded_by, rows_total, rows_ok, rows_error, errors, result from ${this.t("import_batch")} where project_id = $1 order by created_at desc limit $2`,
      [pid, limit],
    );
    const ids = r.rows.map((b) => b.id as string);
    const withFile = new Set<string>(
      ids.length
        ? await this.ds(
            () => this.pool.query(`select import_batch_id from ${this.t("import_file")} where import_batch_id = any($1::uuid[])`, [ids]).then((x) => x.rows.map((y) => y.import_batch_id as string)),
            [] as string[],
          )
        : [],
    );
    return r.rows.map((b) => ({
      id: b.id,
      filename: b.filename,
      createdAt: iso(b.created_at),
      uploadedBy: b.uploaded_by ?? "",
      rowsTotal: b.rows_total,
      rowsOk: b.rows_ok,
      rowsError: b.rows_error,
      errors: b.errors ?? [],
      result: b.result && Object.keys(b.result).length ? b.result : undefined,
      hasFile: withFile.has(b.id),
    }));
  }

  // ---------------------------------------------------------------- IoT
  async addIotReadings(readings: IotReading[]): Promise<boolean[]> {
    if (!readings.length) return [];
    return this.tx((c) => this.insertIot(c, readings, "ingest"));
  }

  private async insertIot(c: PoolClient, readings: IotReading[], source: string): Promise<boolean[]> {
    if (!readings.length) return [];
    const rigId = new Map((await c.query(`select code, id from ${this.t("rig")}`)).rows.map((r) => [r.code as string, r.id as string]));
    const flags: boolean[] = [];
    // Chunked multi-row insert; ON CONFLICT (rig_id, ts) DO NOTHING keeps the first reading.
    for (let i = 0; i < readings.length; i += 200) {
      const chunk = readings.slice(i, i + 200);
      const params: unknown[] = [];
      const values = chunk.map((r, k) => {
        const b = k * 11;
        params.push(rigId.get(r.rigCode) ?? null, r.ts, r.lon, r.lat, r.depth ?? null, r.rop ?? null, r.torque ?? null, r.pressure ?? null, r.rpm ?? null, r.status ?? null, k);
        return `($${b + 1}::uuid, $${b + 2}::timestamptz, $${b + 3}::float8, $${b + 4}::float8, $${b + 5}::numeric, $${b + 6}::numeric, $${b + 7}::numeric, $${b + 8}::numeric, $${b + 9}::numeric, $${b + 10}::text, $${b + 11}::int)`;
      });
      const r = await c.query(
        `with v(rig_id, ts, lon, lat, depth, rop, torque, pressure, rpm, status, k) as (values ${values.join(",")})
         insert into ${this.t("iot_reading")} (rig_id, ts, location, depth_m, rop_m_h, torque_knm, pressure_bar, rpm, status, source)
         select rig_id, ts, ST_SetSRID(ST_MakePoint(lon, lat), 4326), depth, rop, torque, pressure, rpm, status, '${source === "simulator" ? "simulator" : "ingest"}'
           from v where rig_id is not null
         on conflict (rig_id, ts) do nothing
         returning rig_id, ts`,
        params,
      );
      const got = new Set(r.rows.map((x) => `${x.rig_id}|${iso(x.ts)}`));
      for (const rd of chunk) {
        const k = `${rigId.get(rd.rigCode)}|${new Date(rd.ts).toISOString()}`;
        flags.push(got.delete(k)); // first occurrence only (same key twice in one batch => 2nd rejected)
      }
    }
    // Rig last position/status only moves forward in time (IOT-S06).
    await c.query(
      `update ${this.t("rig")} r set last_seen_at = x.ts, last_location = x.location, status = coalesce(x.status, r.status)
         from (select distinct on (rig_id) rig_id, ts, location, status from ${this.t("iot_reading")}
                where rig_id = any($1::uuid[]) order by rig_id, ts desc) x
        where r.id = x.rig_id and (r.last_seen_at is null or x.ts > r.last_seen_at)`,
      [[...new Set(readings.map((r) => rigId.get(r.rigCode)).filter(Boolean))]],
    );
    return flags;
  }

  // ---------------------------------------------------------------- alerts
  async listAlertRules(): Promise<AlertRule[]> {
    const pid = await this.pid();
    let r = await this.pool.query(`select id, kind, name, enabled, severity, params from ${this.t("alert_rule")} where project_id = $1 order by created_at, kind`, [pid]);
    const have = new Set(r.rows.map((x) => x.kind));
    if (DEFAULT_RULES.some((d) => !have.has(d.kind))) {
      await this.ensureRules(this.pool, pid);
      r = await this.pool.query(`select id, kind, name, enabled, severity, params from ${this.t("alert_rule")} where project_id = $1 order by created_at, kind`, [pid]);
    }
    const order = new Map(DEFAULT_RULES.map((d, i) => [d.kind, i]));
    return r.rows
      .map((x) => ({ id: x.id, kind: x.kind as AlertKind, name: x.name, enabled: x.enabled, severity: x.severity as Severity, params: x.params ?? {} }))
      .sort((a, b) => (order.get(a.kind) ?? 99) - (order.get(b.kind) ?? 99));
  }

  async saveAlertRules(rules: AlertRule[]): Promise<void> {
    const pid = await this.pid();
    await this.tx(async (c) => {
      for (const r of rules) {
        await c.query(`update ${this.t("alert_rule")} set name = $3, enabled = $4, severity = $5, params = $6 where id = $1 and project_id = $2`, [r.id, pid, r.name, r.enabled, r.severity, JSON.stringify(r.params)]);
      }
    });
  }

  private eventFromRow(e: Row): AlertEvent {
    const d = e.details ?? {};
    return {
      id: e.id,
      ruleId: e.rule_id ?? "",
      kind: (e.kind ?? d.kind) as AlertKind,
      severity: e.severity,
      entity: e.entity ?? d.entity ?? "",
      dedupeKey: e.dedupe_key,
      message: e.message,
      value: d.value ?? undefined,
      threshold: d.threshold ?? undefined,
      date: d.date ?? iso(e.triggered_at).slice(0, 10),
      createdAt: iso(e.triggered_at),
      status: e.status as AlertStatus,
      ackAt: e.acknowledged_at ? iso(e.acknowledged_at) : undefined,
      ackBy: e.acknowledged_by ?? undefined,
      resolvedAt: e.resolved_at ? iso(e.resolved_at) : undefined,
      resolvedBy: e.resolved_by ?? undefined,
    };
  }

  async listAlertEvents(limit = 200): Promise<AlertEvent[]> {
    const pid = await this.pid();
    const r = await this.pool.query(`select * from ${this.t("alert_event")} where project_id = $1 order by triggered_at desc limit $2`, [pid, limit]);
    return r.rows.map((e) => this.eventFromRow(e));
  }

  async addAlertEvents(events: AlertEvent[]): Promise<AlertEvent[]> {
    if (!events.length) return [];
    const pid = await this.pid();
    const out: AlertEvent[] = [];
    for (const e of events) {
      // Arbiter = partial unique index alert_event_dedupe_active_uidx (dedupe_key) WHERE status <> 'resolved'.
      const r = await this.pool.query(
        `insert into ${this.t("alert_event")} (rule_id, project_id, severity, message, details, dedupe_key, status, kind, entity, triggered_at)
         values ($1,$2,$3,$4,$5,$6,'open',$7,$8,$9)
         on conflict (dedupe_key) where status <> 'resolved' do nothing returning *`,
        [e.ruleId || null, pid, e.severity, e.message, JSON.stringify({ value: e.value, threshold: e.threshold, date: e.date, kind: e.kind, entity: e.entity }), e.dedupeKey, e.kind, e.entity, e.createdAt],
      );
      if (r.rows.length) out.push(this.eventFromRow(r.rows[0]));
    }
    return out;
  }

  async ackAlertEvents(ids: string[], by: string, at: string): Promise<number> {
    const pid = await this.pid();
    const r = await this.pool.query(
      `update ${this.t("alert_event")} set status = 'ack', acknowledged_at = $3, acknowledged_by = $4 where project_id = $1 and id = any($2::uuid[]) and status = 'open'`,
      [pid, ids.filter(isUuid), at, by],
    );
    return r.rowCount ?? 0;
  }

  async resolveAlertEvents(ids: string[], by: string, at: string): Promise<number> {
    const pid = await this.pid();
    const r = await this.pool.query(
      `update ${this.t("alert_event")} set status = 'resolved', resolved_at = $3, resolved_by = $4 where project_id = $1 and id = any($2::uuid[]) and status <> 'resolved'`,
      [pid, ids.filter(isUuid), at, by],
    );
    return r.rowCount ?? 0;
  }

  async autoResolve(ruleIds: string[], stillActive: Set<string>, at: string, by = "auto"): Promise<number> {
    const pid = await this.pid();
    const r = await this.pool.query(
      `update ${this.t("alert_event")} set status = 'resolved', resolved_at = $4, resolved_by = $5
        where project_id = $1 and status <> 'resolved' and rule_id = any($2::uuid[]) and not (dedupe_key = any($3::text[]))`,
      [pid, ruleIds.filter(isUuid), [...stillActive], at, by],
    );
    return r.rowCount ?? 0;
  }

  // ---------------------------------------------------------------- reports
  async addDailyReport(rec: DailyReportRecord): Promise<void> {
    const pid = await this.pid();
    await this.pool.query(
      `insert into ${this.t("daily_report")} (id, project_id, report_date, html, recipients, send_status, send_error, provider_message_id, is_test, sent_at, created_at, summary)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       on conflict do nothing`,
      [isUuid(rec.id) ? rec.id : crypto.randomUUID(), pid, rec.date, rec.html ?? null, rec.recipients, rec.status, rec.error ?? null, rec.providerMessageId ?? null, rec.isTest, rec.status === "sent" ? rec.createdAt : null, rec.createdAt, JSON.stringify({ provider: rec.provider })],
    );
  }

  async wasReportSent(date: string): Promise<boolean> {
    const pid = await this.pid();
    const r = await this.pool.query(`select 1 from ${this.t("daily_report")} where project_id = $1 and report_date = $2 and not is_test and send_status = 'sent' limit 1`, [pid, date]);
    return r.rows.length > 0;
  }

  /**
   * 0004 tables (login_attempt, revoked_session) may not exist yet on a DB that only has 0001–0003.
   * Then the login limiter / logout revocation are DISABLED (logged + reported by /api/health/db as
   * migration0004=false) instead of breaking login with a 500. Any other error still throws.
   */
  private async auth<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if ((e as { code?: string })?.code !== "42P01") throw e;
      if (!this.missing0004) console.warn("[db] migration 0004 not applied: login limiter + logout revocation disabled");
      this.missing0004 = true;
      return fallback;
    }
  }

  async recordLoginFailure(keyHash: string, at: string): Promise<void> {
    return this.auth(() => this.recordLoginFailureRaw(keyHash, at), undefined);
  }

  async countLoginFailures(keyHash: string, sinceIso: string): Promise<number> {
    return this.auth(() => this.countLoginFailuresRaw(keyHash, sinceIso), 0);
  }

  async revokeSession(jti: string, expiresAt: string): Promise<void> {
    return this.auth(() => this.revokeSessionRaw(jti, expiresAt), undefined);
  }

  async isSessionRevoked(jti: string): Promise<boolean> {
    return this.auth(() => this.isSessionRevokedRaw(jti), false);
  }

  private async recordLoginFailureRaw(keyHash: string, at: string): Promise<void> {
    await this.pool.query(`insert into ${this.t("login_attempt")} (key_hash, created_at) values ($1, $2)`, [keyHash, at]);
    // opportunistic cleanup (1 % of calls)
    if (Math.random() < 0.01) await this.pool.query(`delete from ${this.t("login_attempt")} where created_at < now() - interval '1 day'`);
  }

  private async countLoginFailuresRaw(keyHash: string, sinceIso: string): Promise<number> {
    const r = await this.pool.query(`select count(*)::int as n from ${this.t("login_attempt")} where key_hash = $1 and created_at >= $2`, [keyHash, sinceIso]);
    return r.rows[0].n;
  }

  private async revokeSessionRaw(jti: string, expiresAt: string): Promise<void> {
    await this.pool.query(`insert into ${this.t("revoked_session")} (jti, expires_at) values ($1, $2) on conflict (jti) do nothing`, [jti, expiresAt]);
    if (Math.random() < 0.05) await this.pool.query(`delete from ${this.t("revoked_session")} where expires_at < now()`);
  }

  private async isSessionRevokedRaw(jti: string): Promise<boolean> {
    const r = await this.pool.query(`select 1 from ${this.t("revoked_session")} where jti = $1`, [jti]);
    return r.rows.length > 0;
  }

  async listDailyReports(limit = 50): Promise<DailyReportRecord[]> {
    const pid = await this.pid();
    const r = await this.pool.query(
      `select id, report_date, created_at, recipients, send_status, send_error, provider_message_id, is_test, summary from ${this.t("daily_report")} where project_id = $1 order by created_at desc limit $2`,
      [pid, limit],
    );
    return r.rows.map((x) => ({
      id: x.id,
      date: dateStr(x.report_date)!,
      createdAt: iso(x.created_at),
      recipients: x.recipients ?? [],
      provider: x.summary?.provider ?? "",
      status: x.send_status,
      isTest: x.is_test,
      error: x.send_error ?? undefined,
      providerMessageId: x.provider_message_id ?? undefined,
    }));
  }

  // ---------------------------------------------------------------- admin data sources (0005)
  /**
   * 0005 tables (iot_device, iot_api_key, import_mapping_profile, import_file) may be missing on a DB
   * that only has 0001–0004: reads return `fallback` (defaults), writes throw MigrationPendingError
   * (HTTP 503 MIGRATION_PENDING). Any other error still throws. Same pattern as auth() for 0004.
   */
  private async ds<T>(fn: () => Promise<T>, fallback: T | typeof WRITE): Promise<T> {
    try {
      const out = await fn();
      this.missing0005 = false;
      return out;
    } catch (e) {
      if ((e as { code?: string })?.code !== "42P01") throw e;
      if (!this.missing0005) console.warn("[db] migration 0005 not applied: admin data sources (device keys, mapping profiles, stored files) disabled");
      this.missing0005 = true;
      if (fallback === WRITE) throw new MigrationPendingError("0005");
      return fallback as T;
    }
  }

  async hasDataSourceTables(): Promise<boolean> {
    const r = await this.pool.query(
      `select to_regclass($1) is not null and to_regclass($2) is not null and to_regclass($3) is not null and to_regclass($4) is not null as ok`,
      [this.t("iot_device"), this.t("iot_api_key"), this.t("import_mapping_profile"), this.t("import_file")],
    );
    this.missing0005 = !r.rows[0].ok;
    return !!r.rows[0].ok;
  }

  async listIotDevices(): Promise<IotDeviceConfig[]> {
    const pid = await this.pid();
    return this.ds(async (): Promise<IotDeviceConfig[]> => {
      const r = await this.pool.query(
        `select device_id, label, kind, silence_minutes, field_map, updated_at, updated_by from ${this.t("iot_device")} where project_id = $1 order by device_id`,
        [pid],
      );
      return r.rows.map((x) => ({
        deviceId: x.device_id,
        label: x.label ?? undefined,
        kind: x.kind,
        silenceMinutes: x.silence_minutes,
        fieldMap: x.field_map ?? {},
        updatedAt: iso(x.updated_at),
        updatedBy: x.updated_by ?? undefined,
      }));
    }, [] as IotDeviceConfig[]);
  }

  async saveIotDevice(cfg: IotDeviceConfig): Promise<void> {
    const pid = await this.pid();
    await this.ds(async () => {
      await this.pool.query(
        `insert into ${this.t("iot_device")} (project_id, device_id, label, kind, silence_minutes, field_map, updated_by, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7, now())
         on conflict (project_id, device_id) do update set label = excluded.label, kind = excluded.kind, silence_minutes = excluded.silence_minutes,
           field_map = excluded.field_map, updated_by = excluded.updated_by, updated_at = now()`,
        [pid, cfg.deviceId, cfg.label ?? null, cfg.kind, cfg.silenceMinutes, JSON.stringify(cfg.fieldMap ?? {}), cfg.updatedBy ?? null],
      );
    }, WRITE);
  }

  async listIotKeys(): Promise<IotApiKeyRecord[]> {
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(
        `select id, device_id, key_prefix, label, created_at, created_by, revoked_at, revoked_by, last_used_at from ${this.t("iot_api_key")} where project_id = $1 order by created_at desc`,
        [pid],
      );
      return r.rows.map(keyRow);
    }, [] as IotApiKeyRecord[]);
  }

  async createIotKey(rec: IotApiKeyRecord, keyHash: string): Promise<void> {
    const pid = await this.pid();
    await this.ds(async () => {
      await this.pool.query(
        `insert into ${this.t("iot_api_key")} (id, project_id, device_id, key_prefix, key_hash, label, created_by, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [rec.id, pid, rec.deviceId, rec.prefix, keyHash, rec.label ?? null, rec.createdBy, rec.createdAt],
      );
    }, WRITE);
  }

  async revokeIotKey(id: string, by: string, at: string): Promise<number> {
    if (!isUuid(id)) return 0;
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(`update ${this.t("iot_api_key")} set revoked_at = $3, revoked_by = $4 where id = $1 and project_id = $2 and revoked_at is null`, [id, pid, at, by]);
      return r.rowCount ?? 0;
    }, WRITE);
  }

  async findIotKeyByHash(keyHash: string): Promise<IotApiKeyRecord | null> {
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(
        `select id, device_id, key_prefix, label, created_at, created_by, revoked_at, revoked_by, last_used_at from ${this.t("iot_api_key")}
          where key_hash = $1 and project_id = $2 and revoked_at is null`,
        [keyHash, pid],
      );
      return r.rows.length ? keyRow(r.rows[0]) : null;
    }, null);
  }

  async touchIotKey(id: string, at: string): Promise<void> {
    await this.ds(async () => {
      await this.pool.query(`update ${this.t("iot_api_key")} set last_used_at = $2 where id = $1 and (last_used_at is null or last_used_at < $2::timestamptz - interval '1 minute')`, [id, at]);
    }, undefined);
  }

  async listMappingProfiles(): Promise<ImportMappingProfile[]> {
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(`select id, name, mapping, created_by, created_at, updated_at from ${this.t("import_mapping_profile")} where project_id = $1 order by name`, [pid]);
      return r.rows.map((x) => ({ id: x.id, name: x.name, mapping: x.mapping ?? {}, createdBy: x.created_by ?? "", createdAt: iso(x.created_at), updatedAt: iso(x.updated_at) }));
    }, [] as ImportMappingProfile[]);
  }

  async saveMappingProfile(p: ImportMappingProfile): Promise<ImportMappingProfile> {
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(
        `insert into ${this.t("import_mapping_profile")} (id, project_id, name, mapping, created_by, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$6)
         on conflict (project_id, name) do update set mapping = excluded.mapping, updated_at = excluded.updated_at
         returning id, name, mapping, created_by, created_at, updated_at`,
        [p.id, pid, p.name, JSON.stringify(p.mapping), p.createdBy, p.updatedAt],
      );
      const x = r.rows[0];
      return { id: x.id, name: x.name, mapping: x.mapping ?? {}, createdBy: x.created_by ?? "", createdAt: iso(x.created_at), updatedAt: iso(x.updated_at) };
    }, WRITE);
  }

  async deleteMappingProfile(id: string): Promise<number> {
    if (!isUuid(id)) return 0;
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(`delete from ${this.t("import_mapping_profile")} where id = $1 and project_id = $2`, [id, pid]);
      return r.rowCount ?? 0;
    }, WRITE);
  }

  async saveImportFile(batchId: string, file: StoredImportFile): Promise<void> {
    await this.ds(async () => {
      await this.pool.query(
        `insert into ${this.t("import_file")} (import_batch_id, filename, content_type, size_bytes, sha256, content) values ($1,$2,$3,$4,$5,$6)
         on conflict (import_batch_id) do nothing`,
        [batchId, file.filename, file.contentType, file.sizeBytes, file.sha256, Buffer.from(file.bytes)],
      );
    }, WRITE);
  }

  async getImportFile(batchId: string): Promise<StoredImportFile | null> {
    if (!isUuid(batchId)) return null;
    const pid = await this.pid();
    return this.ds(async () => {
      const r = await this.pool.query(
        `select f.filename, f.content_type, f.size_bytes, f.sha256, f.content from ${this.t("import_file")} f
           join ${this.t("import_batch")} b on b.id = f.import_batch_id where f.import_batch_id = $1 and b.project_id = $2`,
        [batchId, pid],
      );
      if (!r.rows.length) return null;
      const x = r.rows[0];
      return { filename: x.filename, contentType: x.content_type, sizeBytes: x.size_bytes, sha256: x.sha256, bytes: new Uint8Array(x.content as Buffer) };
    }, null);
  }
}

const WRITE = Symbol("write");

function keyRow(x: Row): IotApiKeyRecord {
  return {
    id: x.id,
    deviceId: x.device_id,
    prefix: x.key_prefix,
    label: x.label ?? undefined,
    createdAt: iso(x.created_at),
    createdBy: x.created_by ?? "",
    revokedAt: x.revoked_at ? iso(x.revoked_at) : undefined,
    revokedBy: x.revoked_by ?? undefined,
    lastUsedAt: x.last_used_at ? iso(x.last_used_at) : undefined,
  };
}

export class NoProjectError extends Error {
  constructor() {
    super("Chưa có project nào trong schema drill.");
    this.name = "NoProjectError";
  }
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
