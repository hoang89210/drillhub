import type { Pool } from "pg";
import { DbUnavailableError } from "./errors";
import { IDENT, isMissingRelation, pgErrorCode } from "./pg";

/**
 * Auth state shared across serverless instances (QA PR2 #5/#7): failed-login counters and revoked
 * session ids. On Postgres these live in the EXISTING auth tables drill.login_attempt and
 * drill.revoked_session (migration 0004) — they stay when Sa drops the drilling business tables.
 */
export interface AuthStore {
  readonly kind: "memory" | "postgres";
  recordLoginFailure(keyHash: string, at: string): Promise<void>;
  countLoginFailures(keyHash: string, sinceIso: string): Promise<number>;
  revokeSession(jti: string, expiresAt: string): Promise<void>;
  isSessionRevoked(jti: string): Promise<boolean>;
}

export class MemoryAuthStore implements AuthStore {
  readonly kind = "memory" as const;
  private failures: { key: string; at: string }[] = [];
  private revoked = new Map<string, string>();

  async recordLoginFailure(keyHash: string, at: string) {
    this.failures.push({ key: keyHash, at });
    if (this.failures.length > 5000) this.failures.splice(0, 1000);
  }
  async countLoginFailures(keyHash: string, sinceIso: string) {
    return this.failures.filter((f) => f.key === keyHash && f.at >= sinceIso).length;
  }
  async revokeSession(jti: string, expiresAt: string) {
    this.revoked.set(jti, expiresAt);
  }
  async isSessionRevoked(jti: string) {
    return this.revoked.has(jti);
  }
}

export class PostgresAuthStore implements AuthStore {
  readonly kind = "postgres" as const;
  /** Set when 0004's auth tables are missing — limiter + logout revocation disabled, login still works. */
  missing0004 = false;
  private readonly s: string;

  constructor(
    private readonly pool: Pool,
    schema = "drill",
  ) {
    if (!IDENT.test(schema)) throw new Error("DB_SCHEMA không hợp lệ");
    this.s = schema;
  }

  private t(name: string) {
    return `${this.s}.${name}`;
  }

  /** Missing table => degrade (fallback, flagged); any other error => DB_NOT_READY (sanitized code). */
  private async run<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (isMissingRelation(e)) {
        if (!this.missing0004) console.warn("[db] migration 0004 not applied: login limiter + logout revocation disabled");
        this.missing0004 = true;
        return fallback;
      }
      const code = pgErrorCode(e);
      console.error("[db] not ready:", code);
      throw new DbUnavailableError(code);
    }
  }

  recordLoginFailure(keyHash: string, at: string) {
    return this.run(async () => {
      await this.pool.query(`insert into ${this.t("login_attempt")} (key_hash, created_at) values ($1, $2)`, [keyHash, at]);
      if (Math.random() < 0.01) await this.pool.query(`delete from ${this.t("login_attempt")} where created_at < now() - interval '1 day'`);
    }, undefined);
  }

  countLoginFailures(keyHash: string, sinceIso: string) {
    return this.run(async () => {
      const r = await this.pool.query(`select count(*)::int as n from ${this.t("login_attempt")} where key_hash = $1 and created_at >= $2`, [keyHash, sinceIso]);
      return r.rows[0].n as number;
    }, 0);
  }

  revokeSession(jti: string, expiresAt: string) {
    return this.run(async () => {
      await this.pool.query(`insert into ${this.t("revoked_session")} (jti, expires_at) values ($1, $2) on conflict (jti) do nothing`, [jti, expiresAt]);
      if (Math.random() < 0.05) await this.pool.query(`delete from ${this.t("revoked_session")} where expires_at < now()`);
    }, undefined);
  }

  isSessionRevoked(jti: string) {
    return this.run(async () => (await this.pool.query(`select 1 from ${this.t("revoked_session")} where jti = $1`, [jti])).rows.length > 0, false);
  }
}
