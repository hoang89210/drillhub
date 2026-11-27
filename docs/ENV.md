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
| EMAIL_PROVIDER | `dryrun` | `dryrun` until Hoàng approves | Real sends ONLY when `EMAIL_PROVIDER=resend` AND `EMAIL_DRY_RUN=false` AND `RESEND_API_KEY` set. Unset / `dryrun` / `smtp` (not implemented) ⇒ dry-run: HTML stored in drill.daily_report, status `dry_run`. A dry-run record does not mark the day as sent. |
| RESEND_API_KEY | pending | pending | Needs user's Resend account. |
| EMAIL_FROM | `onboarding@resend.dev` (default) | pending | e.g. `DrillHub <reports@verified-domain>`; `onboarding@resend.dev` only sends to the Resend account owner. |
| REPORT_RECIPIENTS_FALLBACK | optional | optional | Comma list if drill.report_recipient empty. Default `hoang89210@gmail.com` (only test recipient, DECISIONS #9). |
| DATA_SOURCE | `memory` | `postgres` | `memory` = SIMULATED Metro Line 5 data in-process (no DB). `postgres` = ALL state in schema `drill` via DATABASE_URL. DB unreachable ⇒ pages show an error and APIs return **503 DB_NOT_READY** (never a silent memory fallback). |
| DRILL_SEED_DEMO | unset | unset (preview) / `0` (prod) | Empty DB ⇒ auto-seed the labelled `is_demo=true` simulated project once (advisory lock, idempotent). Unset = on everywhere except `VERCEL_ENV=production`; `1` = force on, `0` = off. |
| DRILL_PROJECT_CODE | unset | optional | Which `drill.project` the app shows; unset = most recently created. |
| TRUST_PROXY | unset | unset | Off Vercel only: `1` = trust `x-real-ip`/`x-forwarded-for` for the login limiter. On Vercel only `x-vercel-forwarded-for` is used. |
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

Per-device keys (migration 0005, admin page `/admin/data-sources?tab=iot`): the ingest endpoint also accepts
`x-api-key: dhk_<8 hex>_<43 base64url>` created by an admin. Only `sha256("drillhub-iot-key|"+key)` and the prefix are stored;
the plaintext is shown once and never logged. A device key only works for its own `device_id` (else 403 `DEVICE_MISMATCH`);
a revoked key gets 401. `INGEST_API_KEY` stays valid for every device (exact constant-time compare) and is optional once
device keys exist; with neither configured the endpoint returns 503 `NOT_CONFIGURED`. A per-device field map (vendor field
names + units: ft/cm, ft/h, m/min, N·m, ft·lbf, kPa, MPa, psi) is applied before validation; a per-device silence threshold
(default 15 min) overrides the `iot_silence` rule.

Migration 0005 (`supabase/migrations/0005_admin_data_sources.sql`, additive + idempotent): `drill.iot_device`, `drill.iot_api_key`,
`drill.import_mapping_profile`, `drill.import_file` (original upload, bytea ≤ 4 MB). GRANT to `drill_app` only, RLS ENABLE + FORCE,
policy `drill_app_all`. Until it is applied: reads fall back to defaults, admin writes return 503 `MIGRATION_PENDING`
(`retry-after: 300`), Excel import still works (`fileStored: false`), only `INGEST_API_KEY` authenticates ingest.

Schema: apply `supabase/migrations/0003_align_decisions.sql` after 0001 + 0002 (additive, idempotent; aligns with DECISIONS.md + "Bổ sung 11:55").

## Health endpoints

- `GET /api/health` — public liveness `{ok, dataSource, time}`. Opens NO DB connection.
- `GET /api/health/db` — public: `{ok: true|false}` only (HTTP 200 / 503).
  With `Authorization: Bearer $CRON_SECRET` (Sa/ops) or an admin session it adds details:
  `{dbOk, configured, currentUser, searchPath, schema, schemaTables, postgis, latencyMs, errorCode?, errorHint?}`.
  Details also include `migration0004` (false ⇒ login limiter + logout revocation are disabled until Sa applies 0004; login still works).
  and `migration0005` (false ⇒ admin data-source writes return 503 MIGRATION_PENDING; see above).
  Runs `select 1, current_user, current_setting('search_path')` + table count + PostGIS version, 4 s budget,
  cached 10 s per instance. `errorCode` is a SQLSTATE (`28P01` wrong password, `28000`/`XX000` pooler user/tenant,
  `3D000` no DB) or `ENOTFOUND`/`ECONNREFUSED`/`timeout`/`tls_certificate` — never the URL or password.
  TLS: `sslmode` is stripped from `DATABASE_URL`; TLS without CA pinning for non-local hosts (Supabase pooler CA).

  Example (Sa): `curl -H "Authorization: Bearer $CRON_SECRET" -H "x-vercel-protection-bypass: …" $PREVIEW/api/health/db`

## Auth state (QA PR2 #5/#7)

- Login limiter: FAILED attempts only, per IP and per email (sha256-hashed keys), 10 per 15 min ⇒ 429.
  Stored in `drill.login_attempt` (0004) on Postgres ⇒ shared by all serverless instances; per-instance in memory mode.
- Logout revokes the session id (`jti`) in `drill.revoked_session` until expiry; every page/API checks it.
  Cookies issued before this change (no `jti`) are rejected once ⇒ users log in again.

## Migration 0004 (Sa must apply on the shared DB, after 0003)

`supabase/migrations/0004_qa_pr2_fixes.sql` (one transaction, idempotent): `core_recovery.recovery_pct` nullable (RQD-only rows);
`is_demo` backfill; `daily_report` unique only for *sent* non-test reports (dry-run no longer blocks the day);
new tables `drill.login_attempt`, `drill.revoked_session` with GRANT to drill_app, ENABLE+FORCE RLS, policy `drill_app_all`.
0003 was revised for fresh installs only (role CHECK dropped before engineer→manager, duplicate pre-check, wrapped in a
transaction) — re-running it on the shared DB is a no-op. Local checks: `bash scripts/test-migrations.sh`.

### 0003 duplicates
If 0003 stops with `duplicate keys exist`, keep the newest row per key, e.g.
`delete from drill.drill_session a using drill.drill_session b where a.project_id=b.project_id and a.work_date=b.work_date and a.ca=b.ca and a.rig_id is not distinct from b.rig_id and a.borehole_id=b.borehole_id and a.created_at < b.created_at;`
(same idea for soil_layer / core_recovery on `(borehole_id, depth_from_m)`), then re-run.

## Migration rule for new tables

Every new table in `drill` must: `grant select, insert, update, delete ... to drill_app`, `enable` + `force row level security`,
and `create policy drill_app_all ... to drill_app using (true) with check (true)` (default privileges only cover DML).
0003's `drill.spt` and 0004's `drill.login_attempt` / `drill.revoked_session` comply; `scripts/test-migrations.sh` checks every table.
