-- DrillHub 0006: schema `monitor` — geotechnical monitoring (M1, corrected per PHAN_TICH_DU_LIEU.md §7).
--
-- * ADDITIVE + IDEMPOTENT: safe to run twice; creates objects only in schema `monitor`.
-- * Does NOT reference schema `drill` (only the 3 auth tables remain there) and NEVER touches amc_*.
-- * Numbered 0006, not 0005: 0005 is frozen in PR #3 and must never be applied.
-- * Data model: 4 layers — catalogue → cycles + raw measurements (one table per measure kind)
--   → derived cache → alerts / reports. `reading` (generic key-value) is deliberately absent.
-- * Units are explicit: coordinates/elevations in m, horizontal distances and delta in mm.
-- * Access: role drill_app only; ENABLE + FORCE RLS + drill_app_all on every table.
-- Run as postgres (Supabase SQL editor or psql on DIRECT_URL).
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'drill_app') then
    raise exception '0006: role drill_app does not exist (create it first, see 0001/0002)';
  end if;
end $$;

create schema if not exists monitor;
comment on schema monitor is 'DrillHub Quan trắc: geotechnical monitoring (Nguyễn Trãi pilot).';
set local search_path = monitor, pg_catalog;

-- The generic reading table of the earlier draft is empty and must not be used.
drop table if exists monitor.reading;

-- ---------------------------------------------------------------------------------------------
-- Layer 1 — catalogue (rarely changes)
create table if not exists monitor.project (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  name text not null check (length(name) between 1 and 300),
  client_name text,                         -- nhà thầu quan trắc
  owner_name text,                          -- chủ đầu tư
  location text,
  crs text not null default 'VN-2000',
  timezone text not null default 'Asia/Ho_Chi_Minh',
  is_demo boolean not null default false,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now()
);

create table if not exists monitor.project_party (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  role text not null check (role in ('owner', 'pm_supervision', 'contractor', 'monitoring', 'designer')),
  name text not null,
  rep_name text,
  rep_title text,
  sign_order int not null default 100,
  is_signer boolean not null default false,
  created_at timestamptz not null default now(),
  unique (project_id, role, name)
);
create index if not exists project_party_project_idx on monitor.project_party (project_id, sign_order);

create table if not exists monitor.standard_ref (
  code text primary key,
  title text not null,
  applies_to text
);

create table if not exists monitor.instrument_type (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,40}$'),
  name_vi text not null,
  measure_kind text not null default 'position'
    check (measure_kind in ('position', 'incl_profile', 'tilt_pair', 'water_depth', 'crack')),
  default_unit text not null,
  quantities jsonb not null default '[]'::jsonb,
  has_depth boolean not null default false,
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  created_by text
);
alter table monitor.instrument_type add column if not exists measure_kind text;
update monitor.instrument_type set measure_kind = 'position' where measure_kind is null;
alter table monitor.instrument_type alter column measure_kind set default 'position';
alter table monitor.instrument_type alter column measure_kind set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'instrument_type_measure_kind_check') then
    alter table monitor.instrument_type add constraint instrument_type_measure_kind_check
      check (measure_kind in ('position', 'incl_profile', 'tilt_pair', 'water_depth', 'crack'));
  end if;
end $$;

create table if not exists monitor.instrument (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  type_code text not null references monitor.instrument_type(code) on update cascade,
  code text not null check (length(code) between 1 and 64),
  group_code text,                          -- CT1, K-12, …
  label text,
  location_desc text,                       -- tấm ống / lưới trục / vị trí
  x numeric, y numeric, z numeric,
  crs text,
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  installed_on date,
  pipe_top_elevation_m numeric,             -- piezometer / inclinometer
  site_datum_offset_m numeric,              -- cote công trình (7,5 = 0,00)
  height_m numeric,                         -- chiều cao cẩu / điểm đo
  depth_m numeric check (depth_m is null or depth_m >= 0),
  status text not null default 'active' check (status in ('active', 'obstructed', 'lost', 'damaged', 'retired')),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  unique (project_id, code)
);
alter table monitor.instrument add column if not exists group_code text;
alter table monitor.instrument add column if not exists site_datum_offset_m numeric;
alter table monitor.instrument add column if not exists height_m numeric;
create index if not exists instrument_project_type_idx on monitor.instrument (project_id, type_code);

create table if not exists monitor.control_point (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  code text not null check (length(code) between 1 and 64),
  kind text not null default 'benchmark' check (kind in ('benchmark', 'reference', 'station', 'other')),
  x numeric, y numeric, z numeric,
  crs text,
  elevation_datum text,
  description text,
  status text not null default 'active' check (status in ('active', 'lost', 'retired')),
  created_at timestamptz not null default now(),
  created_by text,
  unique (project_id, code)
);

create table if not exists monitor.threshold_set (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  type_code text references monitor.instrument_type(code) on update cascade,
  instrument_id uuid references monitor.instrument(id) on delete cascade,
  quantity text not null,
  unit text not null,                       -- unit of level1/2/3 (may differ from raw measurement unit)
  basis text not null default 'baseline' check (basis in ('baseline', 'previous', 'absolute', 'rate')),
  comparison text not null default 'abs' check (comparison in ('abs', 'gt', 'lt')),
  level1 numeric,
  level2 numeric,
  level3 numeric,
  valid_from timestamptz not null,
  valid_to timestamptz,
  condition jsonb not null default '{}'::jsonb,  -- e.g. {"h_lt_m": 30}
  source text,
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
alter table monitor.threshold_set add column if not exists condition jsonb;
update monitor.threshold_set set condition = '{}'::jsonb where condition is null;
alter table monitor.threshold_set alter column condition set default '{}'::jsonb;
alter table monitor.threshold_set alter column condition set not null;
create index if not exists threshold_set_lookup_idx
  on monitor.threshold_set (project_id, type_code, instrument_id, quantity, valid_from desc);

create table if not exists monitor.instrument_baseline (
  id uuid primary key default gen_random_uuid(),
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  quantity_group text not null default '',
  baseline_cycle_id uuid,                   -- FK added after survey_cycle exists
  valid_from timestamptz not null default now(),
  reason text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (instrument_id, quantity_group, valid_from)
);

create table if not exists monitor.equipment (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  kind text not null check (kind in ('total_station', 'level', 'inclinometer_probe', 'other')),
  name text not null,
  serial text,
  calibrated_until date,
  created_at timestamptz not null default now(),
  unique (project_id, kind, name)
);

-- ---------------------------------------------------------------------------------------------
-- Layer 2 — survey cycles and raw measurements (one table per measure kind)
create table if not exists monitor.survey_cycle (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  type_code text not null references monitor.instrument_type(code) on update cascade,
  cycle_no int not null check (cycle_no >= 0),
  label text,
  surveyed_at timestamptz not null,
  surveyor text,
  frequency text not null default 'normal' check (frequency in ('normal', 'increased')),
  note text,
  import_batch_id uuid,                     -- FK added after import_batch exists
  created_at timestamptz not null default now(),
  created_by text,
  unique (project_id, type_code, cycle_no, surveyed_at)  -- a cycle may span 2 dates
);
alter table monitor.survey_cycle drop column if exists is_baseline;  -- baseline is per instrument
create index if not exists survey_cycle_project_ts_idx on monitor.survey_cycle (project_id, type_code, surveyed_at);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'instrument_baseline_baseline_cycle_id_fkey') then
    alter table monitor.instrument_baseline add constraint instrument_baseline_baseline_cycle_id_fkey
      foreign key (baseline_cycle_id) references monitor.survey_cycle(id) on delete set null;
  end if;
end $$;

create table if not exists monitor.import_batch (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  filename text not null check (length(filename) between 1 and 255),
  content_type text,
  size_bytes int not null check (size_bytes between 1 and 4194304),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea,
  sheets jsonb not null default '[]'::jsonb,
  rows_total int not null default 0 check (rows_total >= 0),
  rows_ok int not null default 0 check (rows_ok >= 0),
  rows_error int not null default 0 check (rows_error >= 0),
  errors jsonb not null default '[]'::jsonb,
  status text not null default 'validated' check (status in ('validated', 'imported', 'failed', 'superseded')),
  created_at timestamptz not null default now(),
  created_by text not null
);
create index if not exists import_batch_project_ts_idx on monitor.import_batch (project_id, created_at desc);
-- Upsert target for repeat imports of the same workbook.
create unique index if not exists import_batch_project_sha_idx on monitor.import_batch (project_id, sha256);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'survey_cycle_import_batch_id_fkey') then
    alter table monitor.survey_cycle add constraint survey_cycle_import_batch_id_fkey
      foreign key (import_batch_id) references monitor.import_batch(id) on delete set null;
  end if;
end $$;

-- Raw measurements: status <> 'ok' means value may be null; raw_text keeps the original cell.
create table if not exists monitor.meas_position (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  x_m numeric, y_m numeric, z_m numeric,
  instrument_cycle_no int,                  -- INC-style per-instrument cycle numbering when needed
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  raw_text text,
  source_ref text,
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  -- settlement stores z only; prism/crane_base/strut store all three
  check (status <> 'ok' or (x_m is not null or y_m is not null or z_m is not null)),
  unique (cycle_id, instrument_id)
);
create index if not exists meas_position_instrument_idx on monitor.meas_position (instrument_id, cycle_id);

create table if not exists monitor.meas_incl (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  depth_m numeric not null,
  a_plus numeric, a_minus numeric, b_plus numeric, b_minus numeric,
  instrument_cycle_no int,
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  raw_text text,
  source_ref text,
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  unique (cycle_id, instrument_id, depth_m)
);
create index if not exists meas_incl_instrument_idx on monitor.meas_incl (instrument_id, depth_m);

create table if not exists monitor.meas_tilt (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  direction text not null check (direction in ('X', 'Y', 'A', 'B')),
  d_upper_mm numeric, d_lower_mm numeric,
  h_upper_m numeric, h_lower_m numeric,     -- crane: m; kingpost: store mm as /1000
  instrument_cycle_no int,
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  raw_text text,
  source_ref text,
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  check (status <> 'ok' or (d_upper_mm is not null and d_lower_mm is not null
                            and h_upper_m is not null and h_lower_m is not null)),
  unique (cycle_id, instrument_id, direction)
);
create index if not exists meas_tilt_instrument_idx on monitor.meas_tilt (instrument_id, cycle_id);

create table if not exists monitor.meas_water (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  depth_from_top_m numeric,
  instrument_cycle_no int,
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  raw_text text,
  source_ref text,
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  check (status <> 'ok' or depth_from_top_m is not null),
  unique (cycle_id, instrument_id)
);
create index if not exists meas_water_instrument_idx on monitor.meas_water (instrument_id, cycle_id);

create table if not exists monitor.meas_crack (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  length_mm numeric, width_mm numeric, elevation_m numeric, method text,
  instrument_cycle_no int,
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  raw_text text,
  source_ref text,
  import_batch_id uuid references monitor.import_batch(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  check (status <> 'ok' or (length_mm is not null and width_mm is not null)),
  unique (cycle_id, instrument_id)
);
create index if not exists meas_crack_instrument_idx on monitor.meas_crack (instrument_id, cycle_id);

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

-- Values read from Excel formula cells / INC summary (not raw measurements).
create table if not exists monitor.reference_value (
  id bigint generated always as identity primary key,
  project_id uuid not null references monitor.project(id) on delete cascade,
  cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  instrument_id uuid references monitor.instrument(id) on delete cascade,
  quantity text not null,
  depth_m numeric,
  direction text,
  value numeric,
  unit text not null,
  instrument_cycle_no int,
  source_ref text,
  created_at timestamptz not null default now(),
  created_by text
);
-- Expression UNIQUE must be an index, not a table constraint (Postgres 42601).
create unique index if not exists reference_value_natural_key_idx on monitor.reference_value
  (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, ''));
create index if not exists reference_value_instrument_idx on monitor.reference_value (instrument_id, quantity);

-- ---------------------------------------------------------------------------------------------
-- Layer 3 — derived cache (code only, never hand-edited)
create table if not exists monitor.derived (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  quantity text not null,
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

create table if not exists monitor.derived_cycle (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  quantity text not null,                   -- mean_prev, mean_base, min, max, diff_settlement, rate_avg…
  value numeric,
  unit text not null,
  algo_version text not null default 'm1',
  computed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by text,
  unique (cycle_id, quantity)
);

-- ---------------------------------------------------------------------------------------------
-- Layer 4 — alerts and reports (outputs)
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
create unique index if not exists alert_event_active_key_idx
  on monitor.alert_event (project_id, dedupe_key) where status <> 'resolved';
create index if not exists alert_event_project_status_idx on monitor.alert_event (project_id, status, opened_at desc);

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
  content bytea,                            -- only for status = 'issued'
  status text not null default 'draft' check (status in ('draft', 'issued', 'superseded')),
  signers jsonb not null default '[]'::jsonb,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  check (period_to is null or period_from is null or period_to >= period_from)
);
create index if not exists report_export_project_idx on monitor.report_export (project_id, created_at desc);

create table if not exists monitor.notification_log (
  id bigint generated always as identity primary key,
  alert_id uuid references monitor.alert_event(id) on delete set null,
  channel text not null default 'email',
  recipient text not null,
  status text not null default 'dry_run' check (status in ('dry_run', 'sent', 'failed')),
  detail text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notification_log_alert_idx on monitor.notification_log (alert_id, sent_at desc);

create table if not exists monitor.audit_log (
  id bigint generated always as identity primary key,
  actor text,
  action text not null,
  table_name text not null,
  row_key text not null,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index if not exists audit_log_at_idx on monitor.audit_log (at desc);

-- ---------------------------------------------------------------------------------------------
-- Seed the instrument catalogue. No thresholds are invented (open client questions).
insert into monitor.instrument_type (code, name_vi, measure_kind, default_unit, quantities, has_depth, sort_order, created_by)
select v.code, v.name_vi, v.kind, v.unit, v.q::jsonb, v.has_depth, v.sort_order, 'migration-0006'
from (values
  ('prism',          'Chuyển vị đỉnh tường vây (toàn đạc)', 'position',     'mm',    false, 10, '[{"quantity":"x","unit":"m"},{"quantity":"y","unit":"m"},{"quantity":"z","unit":"m"}]'),
  ('inclinometer',   'Chuyển dịch ngang (inclinometer)',    'incl_profile', 'mm',    true,  20, '[{"quantity":"a_plus","unit":"mm"},{"quantity":"a_minus","unit":"mm"},{"quantity":"b_plus","unit":"mm"},{"quantity":"b_minus","unit":"mm"}]'),
  ('crane_base',     'Chuyển vị móng cẩu tháp',             'position',     'mm',    false, 30, '[{"quantity":"x","unit":"m"},{"quantity":"y","unit":"m"},{"quantity":"z","unit":"m"}]'),
  ('crane_tilt',     'Nghiêng thân cẩu tháp',               'tilt_pair',    'ratio', false, 40, '[{"quantity":"d_upper_mm","unit":"mm"},{"quantity":"d_lower_mm","unit":"mm"},{"quantity":"h_upper_m","unit":"m"},{"quantity":"h_lower_m","unit":"m"}]'),
  ('settlement',     'Lún nền đường / công trình',          'position',     'mm',    false, 50, '[{"quantity":"z","unit":"m"}]'),
  ('crack_gauge',    'Vết nứt đỉnh tường vây',              'crack',        'mm',    false, 60, '[{"quantity":"length_mm","unit":"mm"},{"quantity":"width_mm","unit":"mm"}]'),
  ('piezometer',     'Mực nước ngầm',                       'water_depth',  'm',     false, 70, '[{"quantity":"depth_from_top_m","unit":"m"}]'),
  ('kingpost_tilt',  'Nghiêng kingpost',                    'tilt_pair',    'ratio', false, 80, '[{"quantity":"d_upper_mm","unit":"mm"},{"quantity":"d_lower_mm","unit":"mm"},{"quantity":"h_upper_m","unit":"mm"},{"quantity":"h_lower_m","unit":"mm"}]'),
  ('strut',          'Hệ văng chống (lưới cục bộ)',         'position',     'mm',    false, 90, '[{"quantity":"x","unit":"m"},{"quantity":"y","unit":"m"},{"quantity":"z","unit":"m"}]'),
  ('slab_crack',     'Vết nứt dầm sàn B1/B2',                'crack',        'mm',    false, 100, '[{"quantity":"length_mm","unit":"mm"},{"quantity":"width_mm","unit":"mm"},{"quantity":"elevation_m","unit":"m"}]')
) as v(code, name_vi, kind, unit, has_depth, sort_order, q)
where not exists (select 1 from monitor.instrument_type t where t.code = v.code);
update monitor.instrument_type
   set measure_kind = case code
         when 'inclinometer' then 'incl_profile'
         when 'crane_tilt' then 'tilt_pair'
         when 'kingpost_tilt' then 'tilt_pair'
         when 'piezometer' then 'water_depth'
         when 'crack_gauge' then 'crack'
         when 'slab_crack' then 'crack'
         else 'position' end,
       quantities = case code
         when 'kingpost_tilt' then '[{"quantity":"d_upper_mm","unit":"mm"},{"quantity":"d_lower_mm","unit":"mm"},{"quantity":"h_upper_m","unit":"mm"},{"quantity":"h_lower_m","unit":"mm"}]'::jsonb
         else quantities end
 where created_by = 'migration-0006' or measure_kind = 'position';

-- ---------------------------------------------------------------------------------------------
-- Grants: drill_app only. anon / authenticated get nothing.
grant usage on schema monitor to drill_app;
revoke all on schema monitor from public;
grant select, insert, update, delete on all tables in schema monitor to drill_app;
grant usage, select on all sequences in schema monitor to drill_app;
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

-- RLS: ENABLE + FORCE + drill_app_all on every monitor table (including future ones on re-run).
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
