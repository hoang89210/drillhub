-- DrillHub: schema `drill` inside the shared Supabase project.
-- Does NOT touch public.*, amc_* tables, or the amc_app role.
-- Login + password for drill_app are set out-of-band (never committed).

create extension if not exists postgis with schema extensions;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'drill_app') then
    create role drill_app nologin noinherit nocreatedb nocreaterole nobypassrls;
  end if;
end $$;

create schema if not exists drill;
revoke all on schema drill from public, anon, authenticated;
grant usage on schema drill to drill_app;
grant usage on schema extensions to drill_app;   -- PostGIS types/functions
alter role drill_app set search_path = drill, extensions;
alter role drill_app set statement_timeout = '30s';

set search_path = drill, extensions;

create table if not exists drill.project (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  epc_contractor text,
  boundary geometry(Polygon, 4326),
  planned_meters numeric(12,2) not null default 0 check (planned_meters >= 0),
  planned_boreholes int not null default 0,
  start_date date, end_date date,
  timezone text not null default 'Asia/Bangkok',
  created_at timestamptz not null default now()
);

create table if not exists drill.site (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  code text not null, name text not null,
  boundary geometry(Polygon, 4326),
  unique (project_id, code)
);

create table if not exists drill.rig (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references drill.project(id) on delete set null,
  code text not null unique,
  supplier text, model text,
  status text not null default 'idle'
    check (status in ('drilling','idle','down','moving','offline','maintenance')),
  last_location geometry(Point, 4326),
  last_seen_at timestamptz,
  external_ref text,            -- id in supplier IoT system (adapter)
  created_at timestamptz not null default now()
);

create table if not exists drill.borehole (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  site_id uuid references drill.site(id) on delete set null,
  code text not null,
  location geometry(Point, 4326) not null,   -- WGS84 lon/lat
  ground_elevation_m numeric(8,2),
  design_depth_m numeric(8,2) not null check (design_depth_m > 0),
  status text not null default 'planned' check (status in ('planned','in_progress','done','abandoned')),
  planned_start date, planned_end date,
  unique (project_id, code)
);

create table if not exists drill.import_batch (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references drill.project(id) on delete cascade,
  filename text not null,
  kind text not null default 'xlsx',
  rows_total int not null default 0, rows_ok int not null default 0, rows_error int not null default 0,
  errors jsonb not null default '[]'::jsonb,   -- [{sheet,row,field,message}]
  uploaded_by text,
  created_at timestamptz not null default now()
);

create table if not exists drill.drill_session (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  borehole_id uuid not null references drill.borehole(id) on delete cascade,
  rig_id uuid references drill.rig(id) on delete set null,
  work_date date not null,
  shift text not null default 'day' check (shift in ('day','night')),
  depth_from_m numeric(8,2) not null check (depth_from_m >= 0),
  depth_to_m numeric(8,2) not null,
  run_hours numeric(5,2) not null default 0 check (run_hours >= 0),
  stop_hours numeric(5,2) not null default 0 check (stop_hours >= 0),
  stop_reason text,
  source text not null default 'excel' check (source in ('excel','iot','manual','seed')),
  import_batch_id uuid references drill.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  check (depth_to_m >= depth_from_m),
  check (run_hours + stop_hours <= 24)
);
create index if not exists drill_session_proj_date_idx on drill.drill_session (project_id, work_date);
create index if not exists drill_session_bh_idx on drill.drill_session (borehole_id);
create index if not exists drill_session_rig_idx on drill.drill_session (rig_id, work_date);

create table if not exists drill.iot_reading (
  id bigint generated always as identity primary key,
  rig_id uuid not null references drill.rig(id) on delete cascade,
  ts timestamptz not null,
  location geometry(Point, 4326),
  depth_m numeric(8,2), rop_m_h numeric(8,2), torque_knm numeric(8,2),
  pressure_bar numeric(8,2), rpm numeric(8,2),
  source text not null default 'simulator',
  unique (rig_id, ts)
);
create index if not exists iot_reading_rig_ts_idx on drill.iot_reading (rig_id, ts desc);

create table if not exists drill.soil_layer (
  id uuid primary key default gen_random_uuid(),
  borehole_id uuid not null references drill.borehole(id) on delete cascade,
  depth_from_m numeric(8,2) not null, depth_to_m numeric(8,2) not null,
  description text not null,
  uscs_code text,
  spt_n int check (spt_n is null or spt_n between 0 and 100),
  import_batch_id uuid references drill.import_batch(id) on delete set null,
  check (depth_to_m > depth_from_m)
);
create index if not exists soil_layer_bh_idx on drill.soil_layer (borehole_id, depth_from_m);

create table if not exists drill.core_recovery (
  id uuid primary key default gen_random_uuid(),
  borehole_id uuid not null references drill.borehole(id) on delete cascade,
  depth_from_m numeric(8,2) not null, depth_to_m numeric(8,2) not null,
  recovery_pct numeric(5,2) not null check (recovery_pct between 0 and 100),
  rqd_pct numeric(5,2) check (rqd_pct is null or rqd_pct between 0 and 100),
  import_batch_id uuid references drill.import_batch(id) on delete set null,
  check (depth_to_m > depth_from_m)
);
create index if not exists core_recovery_bh_idx on drill.core_recovery (borehole_id, depth_from_m);

create table if not exists drill.alert_rule (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  kind text not null check (kind in ('progress_delay','rig_stopped','low_core_recovery',
        'spt_anomaly','over_design_depth','iot_silence','geofence')),
  name text not null,
  enabled boolean not null default true,
  severity text not null default 'warning' check (severity in ('info','warning','critical')),
  params jsonb not null default '{}'::jsonb,   -- e.g. {"threshold_pct":10} {"hours":4} {"minutes":30}
  created_at timestamptz not null default now(),
  unique (project_id, kind, name)
);

create table if not exists drill.alert_event (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid references drill.alert_rule(id) on delete set null,
  project_id uuid not null references drill.project(id) on delete cascade,
  rig_id uuid references drill.rig(id) on delete set null,
  borehole_id uuid references drill.borehole(id) on delete set null,
  severity text not null,
  message text not null,
  details jsonb not null default '{}'::jsonb,
  dedupe_key text unique,                      -- avoid duplicate open alerts
  triggered_at timestamptz not null default now(),
  acknowledged_at timestamptz, resolved_at timestamptz
);
create index if not exists alert_event_proj_idx on drill.alert_event (project_id, triggered_at desc);

create table if not exists drill.report_recipient (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  email text not null, name text,
  active boolean not null default true,
  unique (project_id, email)
);

create table if not exists drill.daily_report (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references drill.project(id) on delete cascade,
  report_date date not null,
  summary jsonb not null default '{}'::jsonb,
  html text,
  csv text,
  recipients text[] not null default '{}',
  send_status text not null default 'pending' check (send_status in ('pending','sent','failed','dry_run')),
  send_error text,
  provider_message_id text,
  is_test boolean not null default false,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists daily_report_once_idx on drill.daily_report (project_id, report_date) where not is_test;

create table if not exists drill.app_user (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text,
  password_hash text not null,                 -- bcrypt/argon2, never plaintext
  role text not null default 'viewer' check (role in ('admin','engineer','viewer')),
  created_at timestamptz not null default now()
);
