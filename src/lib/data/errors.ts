/** DATA_SOURCE=postgres but the DB is unreachable / not configured => HTTP 503 DB_NOT_READY (never fake success). */
export class DbUnavailableError extends Error {
  constructor(public readonly reason: string) {
    super(`DB_NOT_READY: ${reason}`);
    this.name = "DbUnavailableError";
  }
}

/** A write needs tables from a migration Sa has not applied yet => HTTP 503 MIGRATION_PENDING. */
export class MigrationPendingError extends Error {
  constructor(public readonly migration: string) {
    super(`MIGRATION_PENDING: ${migration}`);
    this.name = "MigrationPendingError";
  }
}
