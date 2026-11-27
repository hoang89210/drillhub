import "server-only";
import { Pool } from "pg";
import { type AuthStore, MemoryAuthStore, PostgresAuthStore } from "./authStore";
import { DbUnavailableError } from "./errors";
import { pgPoolConfig } from "./pg";

export { DbUnavailableError, MigrationPendingError } from "./errors";

/**
 * Data source switch.
 *  - DATA_SOURCE=memory (default): no DB needed; auth state in memory (single instance only).
 *  - DATA_SOURCE=postgres: DATABASE_URL (drill_app via the pooler). Auth state in the existing
 *    drill auth tables; monitoring data in schema `monitor` (migration 0006). DB down =>
 *    DbUnavailableError => HTTP 503 DB_NOT_READY — never a silent fallback to memory.
 */
const g = globalThis as unknown as { __authStore?: AuthStore; __pgPool?: Pool };

export function dataSource(): "memory" | "postgres" {
  return process.env.DATA_SOURCE === "postgres" ? "postgres" : "memory";
}

/** The shared pool (postgres mode only). Throws DbUnavailableError when DATABASE_URL is missing. */
export function getPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new DbUnavailableError("not_configured");
  if (!g.__pgPool) {
    try {
      g.__pgPool = new Pool(pgPoolConfig({ connectionString: url }));
    } catch {
      throw new DbUnavailableError("bad_url");
    }
    g.__pgPool.on("error", () => undefined);
  }
  return g.__pgPool;
}

export async function getAuthStore(): Promise<AuthStore> {
  if (!g.__authStore) {
    g.__authStore = dataSource() === "postgres" ? new PostgresAuthStore(getPool(), process.env.DB_SCHEMA || "drill") : new MemoryAuthStore();
  }
  return g.__authStore;
}

/** Test helper: forget cached store/pool (env changes between tests). */
export async function resetDataLayerForTests() {
  const pool = g.__pgPool;
  g.__authStore = undefined;
  g.__pgPool = undefined;
  await pool?.end().catch(() => undefined);
}
