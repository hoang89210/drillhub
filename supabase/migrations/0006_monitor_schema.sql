-- DrillHub 0006: schema `monitor` — geotechnical monitoring foundation (M0, plan.md §5 / §6 M0).
--
-- * ADDITIVE + IDEMPOTENT: safe to run twice; creates objects only in schema `monitor`.
-- * Does NOT reference schema `drill` at all (Sa is dropping the drilling business tables; the auth
--   tables drill.login_attempt / drill.revoked_session / drill.app_user stay and the app keeps using them).
-- * Never touches amc_* tables.
-- * Numbered 0006, not 0005: 0005 is taken by the frozen PR #3 (admin data sources, never to be applied).
-- * Access: role drill_app only (same server-side role as the auth tables, see the PR notes);
--   anon / authenticated get nothing. Every table: ENABLE + FORCE RLS + policy drill_app_all.
-- * Units are explicit columns (unit text) — values are stored as measured, never silently converted.
-- * created_by / updated_by hold the app user's email (users are not DB rows yet).
-- Run as postgres (Supabase SQL editor or psql on DIRECT_URL).
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'drill_app') then
    raise exception '0006: role drill_app does not exist (create it first, see 0001/0002)';
  end if;
end $$;

create schema if not exists monitor;
comment on schema monitor is 'DrillHub Quan trắc: geotechnical monitoring (instruments, cycles, readings, thresholds, alerts, reports).';
set local search_path = monitor, pg_catalog;

-- ---------------------------------------------------------------------------------------------
-- project: parent of everything (drill.project is being dropped, so monitor has its own).
create table if not exists monitor.project (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  name text not null check (length(name) between 1 and 300),
  client_name text,                         -- e.g. nhà thầu quan trắc
  owner_name text,                          -- chủ đầu tư
  location text,
  crs text not null default 'VN-2000',      -- default coordinate system of the project
  timezone text not null default 'Asia/Ho_Chi_Minh',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now()
);

-- instrument_type: global catalogue (inclinometer, prism, settlement, …). Seeded below.
create table if not exists monitor.instrument_type (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,40}$'),
  name_vi text not null,
  quantities jsonb not null default '[]'::jsonb,   -- [{ "quantity": "dx", "unit": "mm", "label": "Δx" }, …]
  default_unit text not null,
  has_depth boolean not null default false,        -- inclinometer profiles (reading.depth_m)
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  created_by text
);

-- instrument: one monitoring point (INC-01, NT-5, M9, VN1, NN2, K-12, CT1-1, …).
create table if not exists monitor.instrument (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  type_code text not null references monitor.instrument_type(code) on update cascade,
  code text not null check (length(code) between 1 and 64),
  label text,
  location_desc text,                         -- tấm / trục / vị trí
  x numeric, y numeric, z numeric,            -- in `crs`
  crs text,
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  installed_on date,
  pipe_top_elevation_m numeric,               -- piezometer / inclinometer top of pipe
  depth_m numeric check (depth_m is null or depth_m >= 0),
  status text not null default 'active' check (status in ('active', 'obstructed', 'lost', 'damaged', 'retired')),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  unique (project_id, code)
);
create index if not exists instrument_project_type_idx on monitor.instrument (project_id, type_code);

-- control_point: benchmarks / reference points (MC1–MC3, D1, D10, G8, …).
create table if not exists monitor.control_point (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  code text not null check (length(code) between 1 and 64),
  kind text not null default 'benchmark' check (kind in ('benchmark', 'reference', 'station', 'other')),
  x numeric, y numeric, z numeric,
  crs text,
  elevation_datum text,                       -- e.g. 'national', 'site (cote 7,5 = 0,00)'
  description text,
  status text not null default 'active' check (status in ('active', 'lost', 'retired')),
  created_at timestamptz not null default now(),
  created_by text,
  unique (project_id, code)
);

-- import_batch: one uploaded workbook (original bytes kept, ≤ 4 MB).
create table if not exists monitor.import_batch (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  filename text not null check (length(filename) between 1 and 255),
  content_type text,
  size_bytes int not null check (size_bytes between 1 and 4194304),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea,                              -- original file (nullable: may be purged later)
  sheets jsonb not null default '[]'::jsonb,  -- per-sheet summary
  rows_total int not null default 0 check (rows_total >= 0),
  rows_ok int not null default 0 check (rows_ok >= 0),
  rows_error int not null default 0 check (rows_error >= 0),
  errors jsonb not null default '[]'::jsonb,  -- [{sheet,row,column,severity,message}]
  status text not null default 'validated' check (status in ('validated', 'imported', 'failed', 'superseded')),
  created_at timestamptz not null default now(),
  created_by text not null
);
create index if not exists import_batch_project_ts_idx on monitor.import_batch (project_id, created_at desc);
create index if not exists import_batch_sha_idx on monitor.import_batch (project_id, sha256);

-- threshold_set: 3 levels per instrument type or per instrument, time-effective [valid_from, valid_to).
create table if not exists monitor.threshold_set (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  type_code text references monitor.instrument_type(code) on update cascade,
  instrument_id uuid references monitor.instrument(id) on delete cascade,
  quantity text not null,                     -- e.g. 'vector_xy', 'settlement', 'max_disp', 'tilt'
  unit text not null,                         -- 'mm', 'cm', 'ratio', '%H', …
  basis text not null default 'baseline' check (basis in ('baseline', 'previous', 'absolute', 'rate')),
  comparison text not null default 'abs' check (comparison in ('abs', 'gt', 'lt')),
  level1 numeric,                             -- cảnh báo 1
  level2 numeric,                             -- cảnh báo 2
  level3 numeric,                             -- hành động / dừng thi công
  valid_from timestamptz not null,
  valid_to timestamptz,                       -- null = still in force
  source text,                                -- who issued it / document reference
  note text,
  created_at timestamptz not null default now(),
  created_by text,
  check (type_code is not null or instrument_id is not null),
  check (level1 is not null or level2 is not null or level3 is not null),
  check (level1 is null or level2 is null or level1 <= level2),
  check (level2 is null or level3 is null or level2 <= level3),
  check (level1 is null or level3 is null or level1 <= level3),
  check (valid_to is null or valid_to > valid_from)
);
create index if not exists threshold_set_lookup_idx on monitor.threshold_set (project_id, type_code, instrument_id, quantity, valid_from desc);

-- survey_cycle: one measurement round (CK n) of one instrument type.
create table if not exists monitor.survey_cycle (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  type_code text not null references monitor.instrument_type(code) on update cascade,
  cycle_no int not null check (cycle_no >= 0),
  label text,                                 -- 'CK1', 'CK0', …
  surveyed_at timestamptz not null,
  surveyor text,
  frequency text not null default 'normal' check (frequency in ('normal', 'increased')),
  is_baseline boolean not null default false,
  note text,
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  unique (project_id, type_code, cycle_no, surveyed_at)  -- a cycle may span 2 dates (CK1 20/04 + 21/04)
);
create index if not exists survey_cycle_project_ts_idx on monitor.survey_cycle (project_id, type_code, surveyed_at);

-- reading: raw values as measured. value null + status when not measured (vướng / mất / lỗi ô).
create table if not exists monitor.reading (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  quantity text not null,                     -- 'x','y','z','disp_a','disp_b','length','width','water_depth','f','h', …
  depth_m numeric,                            -- inclinometer profile depth
  direction text,                             -- 'A','B','X','Y'
  sub_point text,                             -- e.g. upper/lower point of a tilt pair
  value numeric,
  unit text not null,
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  raw_text text,                              -- original cell text when not a clean number
  source_ref text,                            -- 'sheet!A12'
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  check (status <> 'ok' or value is not null)
);
create unique index if not exists reading_natural_key_idx on monitor.reading
  (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, ''), coalesce(sub_point, ''));
create index if not exists reading_instrument_idx on monitor.reading (instrument_id, quantity);

-- derived: computed on import, never edited by hand (Δ vs baseline / previous, vector, ɛ, rate, extremes).
create table if not exists monitor.derived (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  quantity text not null,                     -- 'dx_base','dx_prev','vector_xy','eps','rate','max_disp', …
  depth_m numeric,
  direction text,
  value numeric,
  unit text not null,
  baseline_cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  previous_cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  algo_version text not null default 'm1',
  computed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by text
);
create unique index if not exists derived_natural_key_idx on monitor.derived
  (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, ''));
create index if not exists derived_instrument_idx on monitor.derived (instrument_id, quantity);

-- alert_event: threshold exceedance (level 1–3), workflow open → ack → resolved.
create table if not exists monitor.alert_event (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  instrument_id uuid references monitor.instrument(id) on delete cascade,
  cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  threshold_set_id uuid references monitor.threshold_set(id) on delete set null,
  level smallint not null check (level between 1 and 3),
  quantity text not null,
  value numeric,
  threshold_value numeric,
  unit text not null,
  message text,
  dedupe_key text not null,
  status text not null default 'open' check (status in ('open', 'ack', 'resolved')),
  action text check (action is null or action in ('increase_frequency', 'notify', 'stop_work', 'other')),
  opened_at timestamptz not null default now(),
  ack_at timestamptz, ack_by text,
  resolved_at timestamptz, resolved_by text,
  note text,
  created_at timestamptz not null default now(),
  created_by text
);
create unique index if not exists alert_event_active_key_idx on monitor.alert_event (project_id, dedupe_key) where status <> 'resolved';
create index if not exists alert_event_project_status_idx on monitor.alert_event (project_id, status, opened_at desc);

-- site_note: «Vướng đường công vụ», «không tiếp cận», «mất mốc», …
create table if not exists monitor.site_note (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  instrument_id uuid references monitor.instrument(id) on delete cascade,
  cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  kind text not null default 'other' check (kind in ('obstructed', 'no_access', 'lost', 'damaged', 'other')),
  text text not null check (length(text) between 1 and 2000),
  noted_at timestamptz not null default now(),
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text
);
create index if not exists site_note_project_idx on monitor.site_note (project_id, noted_at desc);

-- report_export: cycle / monthly report files and who signed them.
create table if not exists monitor.report_export (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  kind text not null check (kind in ('cycle', 'monthly')),
  period_from date,
  period_to date,
  cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  format text not null check (format in ('pdf', 'docx', 'xlsx', 'html')),
  filename text not null,
  size_bytes int check (size_bytes is null or size_bytes >= 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  content bytea,
  status text not null default 'draft' check (status in ('draft', 'issued', 'superseded')),
  signers jsonb not null default '[]'::jsonb, -- [{ role, name, signed_at }] (3 parties)
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  check (period_to is null or period_from is null or period_to >= period_from)
);
create index if not exists report_export_project_idx on monitor.report_export (project_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Seed the instrument type catalogue (no thresholds: those come from the client, plan §7).
-- `where not exists` so a re-run inserts nothing (and never trips RLS on re-run).
insert into monitor.instrument_type (code, name_vi, default_unit, has_depth, sort_order, quantities, created_by)
select v.code, v.name_vi, v.unit, v.has_depth, v.sort_order, v.q::jsonb, 'migration-0006'
from (values
  ('prism',          'Chuyển vị đỉnh tường vây (toàn đạc)', 'mm', false, 10, '[{"quantity":"x","unit":"m"},{"quantity":"y","unit":"m"},{"quantity":"z","unit":"m"}]'),
  ('inclinometer',   'Chuyển dịch ngang (inclinometer)',    'mm', true,  20, '[{"quantity":"disp_a","unit":"mm"},{"quantity":"disp_b","unit":"mm"}]'),
  ('crane_base',     'Chuyển vị móng cẩu tháp',             'mm', false, 30, '[{"quantity":"x","unit":"m"},{"quantity":"y","unit":"m"},{"quantity":"z","unit":"m"}]'),
  ('crane_tilt',     'Nghiêng thân cẩu tháp',               'ratio', false, 40, '[{"quantity":"f","unit":"mm"},{"quantity":"h","unit":"m"}]'),
  ('settlement',     'Lún nền đường / công trình',          'mm', false, 50, '[{"quantity":"z","unit":"m"}]'),
  ('crack_gauge',    'Vết nứt',                             'mm', false, 60, '[{"quantity":"length","unit":"mm"},{"quantity":"width","unit":"mm"}]'),
  ('piezometer',     'Mực nước ngầm',                       'm',  false, 70, '[{"quantity":"water_depth","unit":"m"},{"quantity":"water_level","unit":"m"}]'),
  ('kingpost_tilt',  'Nghiêng kingpost',                    'ratio', false, 80, '[{"quantity":"f","unit":"mm"},{"quantity":"h","unit":"m"}]'),
  ('strut',          'Hệ văng chống',                       'mm', false, 90, '[{"quantity":"x","unit":"m"},{"quantity":"y","unit":"m"},{"quantity":"z","unit":"m"}]')
) as v(code, name_vi, unit, has_depth, sort_order, q)
where not exists (select 1 from monitor.instrument_type t where t.code = v.code);

-- ---------------------------------------------------------------------------------------------
-- Grants: drill_app only. anon / authenticated / public get nothing (guarded: plain PG may lack them).
grant usage on schema monitor to drill_app;
revoke all on schema monitor from public;
grant select, insert, update, delete on all tables in schema monitor to drill_app;
grant usage, select on all sequences in schema monitor to drill_app;
-- future tables created by postgres in schema monitor (later migrations still add RLS explicitly)
alter default privileges in schema monitor grant select, insert, update, delete on tables to drill_app;
alter default privileges in schema monitor grant usage, select on sequences to drill_app;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema monitor from %I', r);
      execute format('revoke all on all tables in schema monitor from %I', r);
      execute format('revoke all on all sequences in schema monitor from %I', r);
    end if;
  end loop;
end $$;

-- RLS: ENABLE + FORCE + single policy drill_app_all on every monitor table.
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'monitor' and c.relkind = 'r' loop
    execute format('alter table monitor.%I enable row level security', t.relname);
    execute format('alter table monitor.%I force row level security', t.relname);
    execute format('drop policy if exists drill_app_all on monitor.%I', t.relname);
    execute format('create policy drill_app_all on monitor.%I for all to drill_app using (true) with check (true)', t.relname);
  end loop;
end $$;

commit;
