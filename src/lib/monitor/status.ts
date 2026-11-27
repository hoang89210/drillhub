import type { Pool } from "pg";
import { MigrationPendingError } from "@/lib/data/errors";
import { MONITOR_MIGRATION, MONITOR_SCHEMA, MONITOR_TABLES } from "./schema";

export interface MonitorStatus {
  /** All 12 tables of migration 0006 exist. */
  applied: boolean;
  migration: string;
  missingTables: string[];
  projects?: number;
  instrumentTypes?: number;
}

/**
 * Is schema `monitor` there? Reads only the catalog (to_regclass) + 2 counts, so it is safe to call
 * before Sa applies 0006: then applied=false and callers degrade (read: empty, write: 503).
 * Connection errors propagate (callers map them to DB_NOT_READY).
 */
export async function monitorStatusFor(pool: Pool): Promise<MonitorStatus> {
  const r = await pool.query<{ t: string; present: boolean }>(
    `select t, to_regclass($1 || '.' || t) is not null as present from unnest($2::text[]) as t`,
    [MONITOR_SCHEMA, [...MONITOR_TABLES]],
  );
  const missingTables = r.rows.filter((x) => !x.present).map((x) => x.t);
  const status: MonitorStatus = { applied: missingTables.length === 0, migration: MONITOR_MIGRATION, missingTables };
  if (status.applied) {
    const c = await pool.query(`select (select count(*)::int from monitor.project) as p, (select count(*)::int from monitor.instrument_type) as it`);
    status.projects = c.rows[0].p;
    status.instrumentTypes = c.rows[0].it;
  }
  return status;
}

/** Guard for future monitor writes (M1): throws MigrationPendingError => HTTP 503 MIGRATION_PENDING. */
export function assertMonitorApplied(s: MonitorStatus): void {
  if (!s.applied) throw new MigrationPendingError(MONITOR_MIGRATION);
}
