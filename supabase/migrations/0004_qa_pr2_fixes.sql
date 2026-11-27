-- DrillHub 0004: QA PR#2 fixes (Nga 12:25) + DECISIONS "Bổ sung 12:27". ADDITIVE + IDEMPOTENT.
-- Run as postgres after 0001–0003 (0003 is already applied on the shared DB; this file never
-- assumes the revised 0003). Every new table: GRANT to drill_app, ENABLE + FORCE RLS,
-- policy drill_app_all (default privileges only cover DML on existing roles).
begin;
set local search_path = drill, extensions;

-- 1. core_recovery: RQD-only rows allowed (recovery_pct nullable; range check unchanged).
alter table drill.core_recovery alter column recovery_pct drop not null;

-- 2. is_demo backfill for projects created before 0003 that carry simulated data.
update drill.project set is_demo = true
 where is_demo = false and (name ilike '%giả lập%' or name ilike '%simulated%' or code ilike '%demo%');

-- 3. A dry-run / failed record must not mark the day as sent: only one *sent* non-test report per day.
drop index if exists drill.daily_report_once_idx;
create unique index if not exists daily_report_sent_once_idx on drill.daily_report (project_id, report_date)
  where not is_test and send_status = 'sent';

-- 4. Login rate limit shared across serverless instances (failures only; successes are not counted).
create table if not exists drill.login_attempt (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null,               -- sha256(email|ip) hex, no raw email/IP stored
  created_at timestamptz not null default now()
);
create index if not exists login_attempt_key_ts_idx on drill.login_attempt (key_hash, created_at desc);

-- 5. Server-side logout: revoked session ids (jti) until their natural expiry.
create table if not exists drill.revoked_session (
  jti text primary key,
  expires_at timestamptz not null,
  revoked_at timestamptz not null default now()
);
create index if not exists revoked_session_exp_idx on drill.revoked_session (expires_at);

-- Grants + RLS for the new tables (drill_app only; anon/authenticated get nothing).
grant select, insert, update, delete on drill.login_attempt, drill.revoked_session to drill_app;
revoke all on drill.login_attempt, drill.revoked_session from anon, authenticated;
alter table drill.login_attempt enable row level security;
alter table drill.login_attempt force row level security;
alter table drill.revoked_session enable row level security;
alter table drill.revoked_session force row level security;
drop policy if exists drill_app_all on drill.login_attempt;
create policy drill_app_all on drill.login_attempt for all to drill_app using (true) with check (true);
drop policy if exists drill_app_all on drill.revoked_session;
create policy drill_app_all on drill.revoked_session for all to drill_app using (true) with check (true);

commit;
