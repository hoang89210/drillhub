# DrillHub env vars (Vercel project `drillhub`, scope hoang89210s-projects)
Values never in git. Ops (Sa) sets them with `vercel env add`.

| Name | Preview | Production | Notes |
|---|---|---|---|
| DATABASE_URL | yes | yes (set at prod time) | Supavisor transaction pooler :6543, user `drill_app.<ref>`, `?pgbouncer=true&sslmode=require`. Use for runtime queries. No prepared statements (postgres.js: `prepare:false`). |
| DIRECT_URL | yes | yes | Session pooler :5432, same user. For migrations/ORM introspection only. |
| DB_SCHEMA | `drill` | `drill` | All tables live in schema `drill` (search_path of drill_app = drill, extensions). |
| CRON_SECRET | yes | yes (different value) | Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; reject otherwise. |
| INGEST_API_KEY | yes | yes (different) | IoT ingest POST `/api/ingest/iot` header `x-api-key`. |
| SESSION_SECRET | yes | yes (different) | Sign demo-login session cookie (HMAC/JWT). |
| REPORT_TZ | `Asia/Bangkok` | same | |
| EMAIL_PROVIDER | `dryrun` until key | `resend`/`smtp` | `dryrun` = store HTML in drill.daily_report + console log, status `dry_run`. |
| RESEND_API_KEY | pending | pending | Needs user's Resend account. |
| EMAIL_FROM | pending | pending | e.g. `DrillHub <reports@verified-domain>`; `onboarding@resend.dev` only sends to the Resend account owner. |
| REPORT_RECIPIENTS_FALLBACK | optional | optional | Comma list if drill.report_recipient empty. |
| SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS | alt | alt | Only if SMTP chosen instead of Resend. |

Vercel Cron (Hobby plan = max once/day per job, ±59 min, Production deployments only):
- `0 11 * * *` -> /api/cron/daily-report (18:00–18:59 Asia/Bangkok)
- `0 23 * * *` -> /api/cron/iot-tick (06:00 ICT daily backfill/cleanup)
Sub-daily IoT simulation: do a "lazy tick" (generate simulated readings for elapsed time when map/dashboard/API is read, capped), plus `npm run simulate` script hitting the ingest endpoint. Preview has no cron: test with the "Gửi thử" button or curl with CRON_SECRET.
