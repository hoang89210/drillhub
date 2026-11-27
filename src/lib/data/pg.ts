/**
 * Shared Postgres connection settings (Supabase Supavisor pooler, role drill_app). Server-only.
 * No named prepared statements and no session state: the transaction pooler does not keep them.
 */
export const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

export interface PgOptions {
  connectionString: string;
  /** Force TLS off (local tests). Default: TLS unless host is localhost / unix socket. */
  ssl?: boolean;
  max?: number;
}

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

/** Sanitized error code: a SQLSTATE or Node error code, never the URL / password / SQL. */
export function pgErrorCode(e: unknown): string {
  const c = (e as { code?: unknown })?.code;
  if (typeof c === "string" && /^[A-Z0-9_]{2,20}$/.test(c)) return c;
  const m = String((e as Error)?.message ?? "");
  if (/timeout/i.test(m)) return "timeout";
  if (/self[- ]signed|certificate/i.test(m)) return "tls_certificate";
  if (/Invalid URL/i.test(m)) return "bad_url";
  return "connect_failed";
}

/** SQLSTATE 42P01 undefined_table / 3F000 invalid_schema_name: a migration is not applied yet. */
export const isMissingRelation = (e: unknown) => ["42P01", "3F000"].includes((e as { code?: string })?.code ?? "");
