-- DrillHub 0007: M2 field inputs — crack photos, levelling observations, benchmark stability.
-- ADDITIVE + IDEMPOTENT. Only schema `monitor`. Never touches drill_* or amc_*.
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'drill_app') then
    raise exception '0007: role drill_app does not exist';
  end if;
end $$;

set local search_path = monitor, pg_catalog;

insert into monitor.instrument_type (code, name_vi, measure_kind, default_unit, has_depth, sort_order, created_by)
values ('leveling', 'Bình sai lưới độ cao (HHMAPS)', 'position', 'mm', false, 110, 'migration-0007')
on conflict (code) do nothing;

-- Ảnh vết nứt / ảnh hiện trường (F-71). Original bytes stay outside Git; stored in DB.
create table if not exists monitor.attachment (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  instrument_id uuid references monitor.instrument(id) on delete cascade,
  cycle_id uuid references monitor.survey_cycle(id) on delete set null,
  kind text not null default 'crack' check (kind in ('crack', 'site', 'other')),
  filename text not null check (length(filename) between 1 and 255),
  content_type text,
  size_bytes int not null check (size_bytes between 1 and 4194304),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea,
  note text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (project_id, instrument_id, cycle_id, sha256)
);
create index if not exists attachment_instrument_idx on monitor.attachment (instrument_id, created_at desc);

-- Kết quả bình sai lưới độ cao (HHMAPS) và ổn định mốc cơ sở (F-23).
create table if not exists monitor.leveling_obs (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  from_point text not null,
  to_point text not null,
  dh_m numeric,
  stations int check (stations is null or stations >= 0),
  adjusted_dh_m numeric,
  created_by text,
  created_at timestamptz not null default now(),
  unique (cycle_id, from_point, to_point)
);
create index if not exists leveling_obs_cycle_idx on monitor.leveling_obs (cycle_id);

create table if not exists monitor.control_point_value (
  id bigint generated always as identity primary key,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  control_point_id uuid not null references monitor.control_point(id) on delete cascade,
  z_adjusted_m numeric,
  deviation_mm numeric,
  stable boolean,
  created_by text,
  created_at timestamptz not null default now(),
  unique (cycle_id, control_point_id)
);
create index if not exists control_point_value_point_idx on monitor.control_point_value (control_point_id, cycle_id);

grant usage on schema monitor to drill_app;
revoke all on schema monitor from public;
grant select, insert, update, delete on all tables in schema monitor to drill_app;
grant usage, select on all sequences in schema monitor to drill_app;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema monitor from %I', r);
    end if;
  end loop;
end $$;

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
