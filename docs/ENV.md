# DrillHub env vars (Vercel project `drillhub`, scope hoang89210s-projects)
Values never in git. Ops (Sa) sets them with `vercel env add`.

| Name | Preview | Production | Notes |
|---|---|---|---|
| DATABASE_URL | yes | yes (set at prod time) | Supavisor transaction pooler :6543, user `drill_app.<ref>`, `?pgbouncer=true&sslmode=require`. Use for runtime queries. No prepared statements (postgres.js: `prepare:false`). |
| DIRECT_URL | yes | yes | Session pooler :5432, same user. For migrations/ORM introspection only. |
| DB_SCHEMA | `drill` | `drill` | All tables live in schema `drill` (search_path of drill_app = drill, extensions). |
| CRON_SECRET | yes | yes (different value) | Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; reject otherwise. |
| INGEST_API_KEY | yes | yes (different) | IoT ingest `POST /api/iot/ingest` (DECISIONS #8, canonical; `/api/ingest/iot` kept as alias) header `x-api-key`. Exact match; never in the query string. |
| SESSION_SECRET | yes | yes (different) | Sign demo-login session cookie (HMAC-SHA256), ≥ 32 random chars. **Required** on Vercel: without it login returns 503. |
| REPORT_TZ | `Asia/Bangkok` | same | |
| EMAIL_DRY_RUN | `true` | `true` until Hoàng approves | DECISIONS #9 flag. `true`/`1` (or unset) **forces dry-run** whatever EMAIL_PROVIDER says. Real send only when `EMAIL_DRY_RUN=false` AND `EMAIL_PROVIDER=resend` AND `RESEND_API_KEY` set. |
| EMAIL_PROVIDER | `dryrun` until key | `resend`/`smtp` | `dryrun` = store HTML in drill.daily_report + console log, status `dry_run`. Also forces dry-run (both flags supported). `smtp` not implemented yet ⇒ dry-run. |
| RESEND_API_KEY | pending | pending | Needs user's Resend account. |
| EMAIL_FROM | `onboarding@resend.dev` (default) | pending | e.g. `DrillHub <reports@verified-domain>`; `onboarding@resend.dev` only sends to the Resend account owner. |
| REPORT_RECIPIENTS_FALLBACK | optional | optional | Comma list if drill.report_recipient empty. Default `hoang89210@gmail.com` (only test recipient, DECISIONS #9). |
| DATA_SOURCE | `memory` | `memory` until DB applied | `memory` = SIMULATED Metro Line 5 data in-process (no DB). `postgres` = schema `drill` via DATABASE_URL (adapter: Phase 1). |
| APP_URL | optional | optional | Absolute base URL for links in the report email. |
| DEMO_USERS_JSON | optional | optional | Override built-in demo users (`[{email, role, displayName, passwordHash: "scrypt$..."}]`). Passwords live only in `/workspace/secrets/drillhub-demo-accounts`. |
| IMPORT_ACCEPT_ALIASES | unset | unset | `1` = also accept Vietnamese/English header aliases in Excel import (default exact template names). |
| SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS | alt | alt | Only if SMTP chosen instead of Resend. |

Vercel Cron (Hobby plan = max once/day per job, ±59 min, Production deployments only):
- `0 11 * * *` -> /api/cron/daily-report (18:00–18:59 Asia/Bangkok)
- `0 23 * * *` -> /api/cron/iot-tick (06:00 ICT daily backfill/cleanup)
Sub-daily IoT simulation: do a "lazy tick" (generate simulated readings for elapsed time when map/dashboard/API is read, capped), plus `npm run simulate` script hitting the ingest endpoint. Preview has no cron: test with the "Gửi thử" button or curl with CRON_SECRET.

Cron / evaluate routes (all require `Authorization: Bearer $CRON_SECRET`; 503 if CRON_SECRET unset, 401 if wrong):
- `GET|POST /api/cron/daily-report` — build + send (or dry-run) today's report.
- `GET|POST /api/cron/iot-tick` — catch up simulated IoT readings.
- `GET|POST /api/cron/evaluate` — evaluate alert rules now (DECISIONS #7b; not in vercel.json, call on demand).

IoT ingest contract (DECISIONS #8): `POST /api/iot/ingest`, header `x-api-key: $INGEST_API_KEY`,
body `{"device_id": str, "readings": [{ts, lat, lon, depth_m, rop_m_h, torque_knm, pressure_bar, rpm, status}]}`,
`status` ∈ drilling|idle|moving|maintenance|down|offline, ≤ 500 readings, body ≤ 1 MB, `ts` ISO 8601 with zone.
Responses: 202 `{received, accepted, duplicates, rejected, errors[]}`; 400 bad body / unknown device_id; 401 key; 413 too big / > 500 readings.
`device_id` maps to `drill.rig.iot_device_id` (migration 0003).

Schema: apply `supabase/migrations/0003_align_decisions.sql` after 0001 + 0002 (additive, idempotent; aligns with DECISIONS.md + "Bổ sung 11:55").

## DB connectivity check (`/api/health/db`)

Public (no auth), like `/api/health`; returns no row data and never the connection string or password:
`{dbOk, configured, dataSource, currentUser, searchPath, schema, schemaTables, postgis, latencyMs, errorCode?, errorHint?}`.
Runs `select 1, current_user, current_setting('search_path')` + table count in `DB_SCHEMA` + PostGIS version,
4 s budget, cached 10 s per instance. HTTP 503 when configured but unreachable. `errorCode` is a SQLSTATE
(`28P01` wrong password, `28000`/`XX000` pooler tenant/user, `3D000` no DB) or a Node code
(`ENOTFOUND`, `ECONNREFUSED`, `timeout`, `tls_certificate`). `/api/health` includes a `db` summary.
TLS: `sslmode` is stripped from `DATABASE_URL` and TLS is used without CA pinning for non-local hosts (Supabase pooler CA).

## Migration rule for new tables

Every new table in `drill` must: `grant select, insert, update, delete ... to drill_app`, `enable` + `force row level security`,
and `create policy drill_app_all ... to drill_app using (true) with check (true)` (default privileges only cover DML).
0003's only new table, `drill.spt`, complies (lines 135–139).
