-- DrillHub 0003: align schema `drill` with /workspace/shared/drillhub/DECISIONS.md
-- (items 1–9 + "Bổ sung 11:55") and QA TEST_PLAN_QA.md §11b items C1–C14 (14 items; the file has
-- 16 headed sections because C6 and C13 each appear twice, plus R8 = new rule kind low_rqd).
-- ADDITIVE + IDEMPOTENT: safe to re-run. Does not rewrite 0001/0002, does not touch public.*,
-- amc_* tables or the amc_app role. Run as postgres (owner of schema drill), after 0001 + 0002.
-- One transaction: any failure (e.g. the duplicate pre-check below) leaves the schema unchanged.
-- Rev. 12:35 (QA PR2 bug 2): role CHECK is dropped BEFORE engineer -> manager, and duplicate rows
-- are reported with a clear error before the upsert unique indexes are created.
-- NOTE: the shared Supabase DB already has the first version applied; further changes go in 0004.

begin;
set local search_path = drill, extensions;

-- C1  app_user.role = admin | manager | viewer  (engineer -> manager)
alter table drill.app_user drop constraint if exists app_user_role_check;   -- old CHECK has no 'manager'
update drill.app_user set role = 'manager' where role = 'engineer';
alter table drill.app_user add constraint app_user_role_check check (role in ('admin','manager','viewer'));

-- C8  project.is_demo (simulated data gets is_demo=true + banner)
alter table drill.project add column if not exists is_demo boolean not null default false;

-- C7  rig.iot_device_id is the ingest join key (external_ref kept for compatibility, deprecated)
alter table drill.rig add column if not exists iot_device_id text;
alter table drill.rig add column if not exists rig_type text;          -- Rigs.loai_may
update drill.rig set iot_device_id = external_ref where iot_device_id is null and external_ref is not null;
create unique index if not exists rig_iot_device_id_uidx on drill.rig (iot_device_id) where iot_device_id is not null;
comment on column drill.rig.external_ref is 'DEPRECATED: use iot_device_id (DECISIONS #8).';
-- C13 rig.status keeps 6 values (drilling/idle/down/moving/offline/maintenance); IoT ingest accepts the same 6.

-- C10 borehole: VN2000 stored raw + warning, never a fabricated WGS84 point
alter table drill.borehole alter column location drop not null;
alter table drill.borehole add column if not exists crs text not null default 'WGS84';
alter table drill.borehole add column if not exists raw_x numeric(14,4);
alter table drill.borehole add column if not exists raw_y numeric(14,4);
alter table drill.borehole add column if not exists coord_warning text;   -- e.g. 'VN2000 chưa chuyển đổi'
alter table drill.borehole add column if not exists groundwater_depth_m numeric(8,2);
alter table drill.borehole add column if not exists chainage text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'borehole_crs_check' and conrelid = 'drill.borehole'::regclass) then
    alter table drill.borehole add constraint borehole_crs_check check (crs in ('WGS84','VN2000'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'borehole_vn2000_no_geom_check' and conrelid = 'drill.borehole'::regclass) then
    alter table drill.borehole add constraint borehole_vn2000_no_geom_check check (crs <> 'VN2000' or location is null);
  end if;
end $$;
update drill.borehole set raw_x = extensions.st_x(location), raw_y = extensions.st_y(location)
  where raw_x is null and location is not null;

-- C2  drill_session.ca = 1 | 2 (DECISIONS #2). Legacy `shift` (day|night) kept nullable; mapping day=1, night=2.
alter table drill.drill_session add column if not exists ca smallint;
update drill.drill_session set ca = case shift when 'night' then 2 else 1 end where ca is null;
alter table drill.drill_session alter column ca set default 1;
alter table drill.drill_session alter column ca set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'drill_session_ca_check' and conrelid = 'drill.drill_session'::regclass) then
    alter table drill.drill_session add constraint drill_session_ca_check check (ca in (1,2));
  end if;
end $$;
alter table drill.drill_session alter column shift drop not null;
alter table drill.drill_session alter column shift drop default;
comment on column drill.drill_session.shift is 'DEPRECATED: use ca (1=day, 2=night).';
-- C6  DrillSessions sheet carries core_recovery_pct / rqd_pct / ghi_chu
alter table drill.drill_session add column if not exists core_recovery_pct numeric(5,2);
alter table drill.drill_session add column if not exists rqd_pct numeric(5,2);
alter table drill.drill_session add column if not exists note text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'drill_session_core_pct_check' and conrelid = 'drill.drill_session'::regclass) then
    alter table drill.drill_session add constraint drill_session_core_pct_check
      check ((core_recovery_pct is null or core_recovery_pct between 0 and 100) and (rqd_pct is null or rqd_pct between 0 and 100));
  end if;
end $$;
-- Pre-check: the upsert unique indexes below would fail on existing duplicates -> explicit error.
do $$
declare n_sess int; n_soil int; n_core int;
begin
  select count(*) into n_sess from (select 1 from drill.drill_session group by project_id, work_date, ca, rig_id, borehole_id having count(*) > 1) d;
  select count(*) into n_soil from (select 1 from drill.soil_layer group by borehole_id, depth_from_m having count(*) > 1) d;
  select count(*) into n_core from (select 1 from drill.core_recovery group by borehole_id, depth_from_m having count(*) > 1) d;
  if n_sess + n_soil + n_core > 0 then
    raise exception '0003: duplicate keys exist (drill_session=% groups, soil_layer=% groups, core_recovery=% groups). Dedupe first (keep newest per key, see docs/ENV.md "0003 duplicates"), then re-run.', n_sess, n_soil, n_core;
  end if;
end $$;

-- C3  UPSERT key session = (project, ngay, ca, ma_may, ma_ho)
create unique index if not exists drill_session_upsert_uidx
  on drill.drill_session (project_id, work_date, ca, rig_id, borehole_id) nulls not distinct;

-- C6  core_recovery rows are written by the importer from DrillSessions (interval = session from/to)
alter table drill.core_recovery add column if not exists drill_session_id uuid references drill.drill_session(id) on delete cascade;
create unique index if not exists core_recovery_upsert_uidx on drill.core_recovery (borehole_id, depth_from_m);

-- C4  UPSERT key soil = (ma_ho, tu_do_sau)
create unique index if not exists soil_layer_upsert_uidx on drill.soil_layer (borehole_id, depth_from_m);
-- C14 template column SoilLayers.ky_hieu_lop (layer code, e.g. Đ4 / CL); uscs_code kept for a USCS class
alter table drill.soil_layer add column if not exists ky_hieu_lop text;
update drill.soil_layer set ky_hieu_lop = uscs_code where ky_hieu_lop is null and uscs_code is not null;
comment on column drill.soil_layer.spt_n is 'DEPRECATED: SPT lives in drill.spt (DECISIONS #5).';

-- C5  SPT table (DECISIONS #5): N int 0–100; "R"/"50/15cm" => n=50, refusal=true, raw kept. Key (ma_ho, do_sau).
create table if not exists drill.spt (
  id uuid primary key default gen_random_uuid(),
  borehole_id uuid not null references drill.borehole(id) on delete cascade,
  depth_m numeric(8,2) not null check (depth_m >= 0),
  n1 smallint check (n1 is null or n1 between 0 and 100),
  n2 smallint check (n2 is null or n2 between 0 and 100),
  n3 smallint check (n3 is null or n3 between 0 and 100),
  n smallint check (n is null or n between 0 and 100),
  refusal boolean not null default false,
  raw text,
  note text,
  import_batch_id uuid references drill.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (borehole_id, depth_m)
);

-- C9  alert_event.status open|ack|resolved + partial unique dedupe (DECISIONS 11:55: WHERE status <> 'resolved')
alter table drill.alert_event add column if not exists status text not null default 'open';
alter table drill.alert_event add column if not exists kind text;
alter table drill.alert_event add column if not exists entity text;
alter table drill.alert_event add column if not exists acknowledged_by text;
alter table drill.alert_event add column if not exists resolved_by text;
update drill.alert_event set status = case when resolved_at is not null then 'resolved'
                                           when acknowledged_at is not null then 'ack' else 'open' end
  where status = 'open' and (resolved_at is not null or acknowledged_at is not null);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'alert_event_status_check' and conrelid = 'drill.alert_event'::regclass) then
    alter table drill.alert_event add constraint alert_event_status_check check (status in ('open','ack','resolved'));
  end if;
end $$;
alter table drill.alert_event drop constraint if exists alert_event_dedupe_key_key;
create unique index if not exists alert_event_dedupe_active_uidx on drill.alert_event (dedupe_key) where status <> 'resolved';
create index if not exists alert_event_dedupe_idx on drill.alert_event (dedupe_key);

-- R8 new rule kind low_rqd (DECISIONS 11:55: RQD < 25% => severity info)
alter table drill.alert_rule drop constraint if exists alert_rule_kind_check;
alter table drill.alert_rule add constraint alert_rule_kind_check check (kind in ('progress_delay','rig_stopped','low_core_recovery',
  'low_rqd','spt_anomaly','over_design_depth','iot_silence','geofence'));

-- C13 IoT reading status = DECISIONS #8 contract
alter table drill.iot_reading add column if not exists status text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'iot_reading_status_check' and conrelid = 'drill.iot_reading'::regclass) then
    alter table drill.iot_reading add constraint iot_reading_status_check
      check (status is null or status in ('drilling','idle','moving','maintenance','down','offline'));
  end if;
end $$;

-- import_batch: dry-run flag + per-entity result for traceability (DECISIONS #3/#4)
alter table drill.import_batch add column if not exists result jsonb not null default '{}'::jsonb;

-- Grants + RLS for the new table (same model as 0002: drill_app only, anon/authenticated nothing)
revoke all on drill.spt from public, anon, authenticated;
grant select, insert, update, delete on drill.spt to drill_app;
alter table drill.spt enable row level security;
alter table drill.spt force row level security;
drop policy if exists drill_app_all on drill.spt;
create policy drill_app_all on drill.spt for all to drill_app using (true) with check (true);

commit;
