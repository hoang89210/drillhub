# DrillHub Quan trắc — env vars (Vercel project `drillhub`, scope hoang89210s-projects)
Values never in git. Ops (Sa) sets them with `vercel env add`. M0 removed the drilling module (plan.md §6 M0).

| Name | Preview | Production | Notes |
|---|---|---|---|
| DATA_SOURCE | `postgres` | `postgres` | `memory` = no DB (auth state per instance). `postgres` = auth state in the drill auth tables + monitoring data in schema `monitor`. DB unreachable ⇒ APIs return **503 DB_NOT_READY** (never a silent memory fallback). |
| DATABASE_URL | yes | yes | Supavisor transaction pooler :6543, user `drill_app.<ref>`. No prepared statements. |
| DIRECT_URL | yes | yes | Session pooler :5432, for migrations only. |
| DB_SCHEMA | `drill` | `drill` | Schema of the **auth tables only** (`login_attempt`, `revoked_session`; `app_user` kept for later). Monitoring tables are always `monitor.*`. |
| SESSION_SECRET | yes | yes (different) | HMAC-SHA256 session cookie, ≥ 32 random chars. **Required** on Vercel: without it login returns 503 NOT_CONFIGURED. |
| CRON_SECRET | yes | yes (different) | Cron routes require `Authorization: Bearer $CRON_SECRET` (503 if unset, 401 if wrong). |
| DEMO_USERS_JSON | optional | optional | Override built-in demo users (`[{email, role, displayName, passwordHash: "scrypt$..."}]`). |
| TRUST_PROXY | unset | unset | Off Vercel only: `1` = trust `x-real-ip` for the login limiter. On Vercel only `x-vercel-forwarded-for` is used. |
| EMAIL_DRY_RUN / EMAIL_PROVIDER / RESEND_API_KEY / EMAIL_FROM / REPORT_RECIPIENTS_FALLBACK / APP_URL | | | Email skeleton (`src/lib/email/send.ts`), dry-run unless `EMAIL_PROVIDER=resend` + `EMAIL_DRY_RUN=false` + key. Real sends need Hoàng's approval. |

No longer read by the code after M0 (harmless if still set in Vercel; Sa may remove them later):
`INGEST_API_KEY`, `DRILL_SEED_DEMO`, `DRILL_PROJECT_CODE`, `REPORT_TZ`, `IMPORT_ACCEPT_ALIASES`.

## Cron
`vercel.json` schedules **no cron** in M0 (`iot-tick` and `daily-report` removed with the drilling module).
Skeleton route `GET|POST /api/cron/ping` (Bearer `CRON_SECRET`) proves the auth path; the monitoring report cron comes in M1.

## Health
- `GET /api/health` — public liveness `{ok, dataSource, time}`. Opens no DB connection.
- `GET /api/health/db` — public: `{ok}` only (HTTP 200 / 503). With `Authorization: Bearer $CRON_SECRET` or an admin session it adds
  `{dbOk, configured, currentUser, searchPath, schema, schemaTables, postgis, migration0004, migrationMonitor, monitorMigration, monitorTables, latencyMs, errorCode?, errorHint?}`.
  - `dbOk` = the DB answers `select 1`. It does **not** depend on any drilling table.
  - `migration0004` = auth tables `login_attempt` + `revoked_session` exist (false ⇒ limiter + logout revocation disabled, login still works).
  - `migrationMonitor` = all 12 tables of `0006_monitor_schema` exist (`monitorTables` = how many). Reported separately; never blocks login.
  - `errorCode` is a sanitized SQLSTATE / Node code, never the URL or password.

## Auth (unchanged by M0)
- Login limiter: FAILED attempts only, per IP and per email (sha256 keys), 10 / 15 min ⇒ 429. Postgres: `drill.login_attempt`.
- Logout revokes the session id (`jti`) in `drill.revoked_session`; every page/API checks it.
- Auth touches **only** `drill.login_attempt` and `drill.revoked_session` (users are built-in / `DEMO_USERS_JSON`).
  Works on prod today where schema `drill` has only `app_user`, `login_attempt`, `revoked_session` (integration test `PROD TODAY`).

## Migration 0006 — schema `monitor` (Sa applies once, after reviewing PR)
`supabase/migrations/0006_monitor_schema.sql` — one transaction, additive, idempotent, no reference to schema `drill`, no `amc_*`.
Numbered 0006 because 0005 belongs to the frozen PR #3 (never apply that one).
Tables: project, instrument_type (seeded with 9 types, no thresholds), instrument, control_point, threshold_set, survey_cycle,
reading, derived, alert_event, site_note, import_batch, report_export. `GRANT USAGE` on the schema + DML on tables/sequences
to `drill_app` (+ default privileges), revoke from public/anon/authenticated, ENABLE + FORCE RLS, policy `drill_app_all` on each.
Before it is applied the app keeps working (home shows "chờ migration", future monitor writes return 503 MIGRATION_PENDING).
Check after applying: `/api/health/db` (Bearer CRON_SECRET) shows `migrationMonitor: true`, `monitorTables: 12`.
Local checks: `bash scripts/test-migrations.sh` (fresh, prod-today, prod+0006, 0006 alone, applied twice each).

## Migration rule for new tables
Every new table must: grant DML to `drill_app`, `enable` + `force row level security`, and
`create policy drill_app_all ... to drill_app using (true) with check (true)`. `scripts/test-migrations.sh` checks every `monitor` table.
Migrations 0001–0004 stay in the repo as history (prod already has them; Sa has dropped the drilling business tables).
