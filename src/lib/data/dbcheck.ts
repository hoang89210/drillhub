import "server-only";
import { Pool } from "pg";
import { MONITOR_MIGRATION, MONITOR_SCHEMA, MONITOR_TABLES } from "@/lib/monitor/schema";
import { pgPoolConfig } from "./pg";

export interface DbCheck {
  dbOk: boolean;
  dataSource: string;
  configured: boolean;
  currentUser?: string;
  searchPath?: string;
  schema: string;
  schemaTables?: number;
  postgis?: string | null;
  /** 0004 applied? (login_attempt + revoked_session exist) — false => limiter/logout revocation disabled. */
  migration0004?: boolean;
  /** Monitoring schema (0006) applied? false => monitor pages show "chờ migration", monitor writes 503 MIGRATION_PENDING. */
  migrationMonitor?: boolean;
  monitorMigration?: string;
  monitorTables?: number;
  latencyMs?: number;
  /** Sanitized: SQLSTATE / Node error code / "timeout" / "not_configured" — never the URL or password. */
  errorCode?: string;
  errorHint?: string;
}

const HINTS: Record<string, string> = {
  not_configured: "DATABASE_URL chưa đặt",
  timeout: "Hết thời gian kết nối (pooler/host/firewall?)",
  ENOTFOUND: "Không phân giải được host",
  ECONNREFUSED: "Host từ chối kết nối (sai port?)",
  ECONNRESET: "Kết nối bị ngắt (TLS/pooler?)",
  ETIMEDOUT: "Hết thời gian kết nối",
  "28P01": "Sai mật khẩu",
  "28000": "Không được phép đăng nhập (user/tenant sai?)",
  "3D000": "Database không tồn tại",
  "42501": "Thiếu quyền",
  XX000: "Lỗi pooler (thường: sai tên user dạng user.project-ref)",
  bad_url: "DATABASE_URL không hợp lệ",
};

function code(e: unknown): string {
  const c = (e as { code?: unknown })?.code;
  if (typeof c === "string" && /^[A-Z0-9_]{2,20}$/.test(c)) return c;
  const m = String((e as Error)?.message ?? "");
  if (/timeout/i.test(m)) return "timeout";
  if (/self[- ]signed|certificate/i.test(m)) return "tls_certificate";
  if (/Invalid URL/i.test(m)) return "bad_url";
  return "unknown";
}

let cache: { at: number; key: string; v: DbCheck } | null = null;

/** `select 1, current_user, search_path` + schema/PostGIS probe, ~4 s budget, cached 10 s. No row data. */
export async function checkDb(): Promise<DbCheck> {
  const schema = process.env.DB_SCHEMA || "drill";
  const key = `${process.env.DATABASE_URL ?? ""}|${schema}`;
  if (cache && cache.key === key && Date.now() - cache.at < 10_000) return cache.v;
  const base = { dataSource: process.env.DATA_SOURCE === "postgres" ? "postgres" : "memory", schema };
  const url = process.env.DATABASE_URL;
  let v: DbCheck;
  if (!url) v = { ...base, dbOk: false, configured: false, errorCode: "not_configured", errorHint: HINTS.not_configured };
  else {
    const t0 = Date.now();
    let pool: Pool | null = null;
    try {
      pool = new Pool({ ...pgPoolConfig({ connectionString: url, max: 1 }), connectionTimeoutMillis: 4_000, statement_timeout: 3_000, query_timeout: 4_000 });
      pool.on("error", () => undefined);
      const r = await pool.query(
        `select 1 as one, current_user as u, current_setting('search_path') as sp,
                (select count(*)::int from pg_catalog.pg_tables where schemaname = $1) as n,
                (select extversion from pg_catalog.pg_extension where extname = 'postgis') as postgis,
                (to_regclass($1 || '.login_attempt') is not null and to_regclass($1 || '.revoked_session') is not null) as m4,
                (select count(*)::int from unnest($3::text[]) as t where to_regclass($2 || '.' || t) is not null) as mon`,
        [schema, MONITOR_SCHEMA, [...MONITOR_TABLES]],
      );
      const row = r.rows[0];
      v = { ...base, dbOk: row.one === 1, configured: true, currentUser: row.u, searchPath: row.sp, schemaTables: row.n, postgis: row.postgis, migration0004: row.m4, migrationMonitor: row.mon === MONITOR_TABLES.length, monitorMigration: MONITOR_MIGRATION, monitorTables: row.mon, latencyMs: Date.now() - t0 };
    } catch (e) {
      const c = code(e);
      v = { ...base, dbOk: false, configured: true, latencyMs: Date.now() - t0, errorCode: c, errorHint: HINTS[c] };
    } finally {
      pool?.end().catch(() => undefined);
    }
  }
  cache = { at: Date.now(), key, v };
  return v;
}
