/** DATA_SOURCE=postgres but the DB is unreachable / not configured => HTTP 503 DB_NOT_READY (never fake success). */
export class DbUnavailableError extends Error {
  constructor(public readonly reason: string) {
    super(`DB_NOT_READY: ${reason}`);
    this.name = "DbUnavailableError";
  }
}
