-- DrillHub 0009: hybrid narrow fact table + indexes for dashboard reads.
-- ADDITIVE + IDEMPOTENT. Schema `monitor` only. Does not drop meas_* or touch amc_* / drill.*.
-- Raw tables (meas_position/water/tilt/incl/crack) stay the source of truth.
-- fact_measurement is a long-format projection (one value per row) for analytics.
-- Rebuild per project with monitor.refresh_fact_measurement(project_id).
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'drill_app') then
    raise exception '0009: role drill_app does not exist';
  end if;
end $$;

set local search_path = monitor, pg_catalog;

create table if not exists monitor.fact_measurement (
  id bigint generated always as identity primary key,
  project_id uuid not null references monitor.project(id) on delete cascade,
  instrument_id uuid not null references monitor.instrument(id) on delete cascade,
  cycle_id uuid not null references monitor.survey_cycle(id) on delete cascade,
  measured_at timestamptz not null,
  type_code text not null,                  -- inclinometer, settlement, piezometer, ...
  measure_kind text not null,               -- position, water_depth, tilt_pair, incl_profile, crack
  quantity text not null,                   -- z_m, depth_from_top_m, d_upper_mm, a_plus, width_mm, ...
  value numeric not null,
  unit text not null,
  depth_m numeric,
  direction text,
  status text not null default 'ok' check (status in ('ok', 'not_measured', 'obstructed', 'invalid')),
  source_table text not null check (source_table in (
    'meas_position', 'meas_water', 'meas_tilt', 'meas_incl', 'meas_crack'
  )),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by text
);

-- Expression UNIQUE must be an index, not a table constraint (Postgres 42601).
create unique index if not exists fact_measurement_natural_idx on monitor.fact_measurement
  (cycle_id, instrument_id, quantity, coalesce(depth_m, -1), coalesce(direction, ''));
create index if not exists fact_measurement_point_time_idx
  on monitor.fact_measurement (project_id, instrument_id, measured_at desc);
create index if not exists fact_measurement_type_time_idx
  on monitor.fact_measurement (project_id, type_code, measured_at desc);

-- Dashboard filters cycles by project + date. Prefix (project_id, type_code, ...) does not
-- serve `where project_id = $1 order by surveyed_at` as well as this one.
create index if not exists survey_cycle_project_at_idx
  on monitor.survey_cycle (project_id, surveyed_at desc);

create or replace function monitor.refresh_fact_measurement(p_project_id uuid)
returns integer
language plpgsql
set search_path = monitor, pg_catalog
as $$
declare
  inserted integer;
begin
  if p_project_id is null then
    raise exception 'refresh_fact_measurement: project_id required';
  end if;

  delete from monitor.fact_measurement where project_id = p_project_id;

  insert into monitor.fact_measurement (
    project_id, instrument_id, cycle_id, measured_at, type_code, measure_kind,
    quantity, value, unit, depth_m, direction, status, source_table, meta, created_by
  )
  select c.project_id, m.instrument_id, m.cycle_id, c.surveyed_at, i.type_code, t.measure_kind,
         v.quantity, v.value, v.unit, null::numeric, null::text, m.status, 'meas_position',
         jsonb_strip_nulls(jsonb_build_object('source_ref', m.source_ref, 'instrument_cycle_no', m.instrument_cycle_no)),
         'refresh_fact_measurement'
    from monitor.meas_position m
    join monitor.survey_cycle c on c.id = m.cycle_id
    join monitor.instrument i on i.id = m.instrument_id
    join monitor.instrument_type t on t.code = i.type_code
    cross join lateral (
      values
        ('x_m'::text, m.x_m, 'm'::text),
        ('y_m'::text, m.y_m, 'm'::text),
        ('z_m'::text, m.z_m, 'm'::text)
    ) as v(quantity, value, unit)
   where c.project_id = p_project_id and v.value is not null

  union all
  select c.project_id, m.instrument_id, m.cycle_id, c.surveyed_at, i.type_code, t.measure_kind,
         'depth_from_top_m', m.depth_from_top_m, 'm', null::numeric, null::text, m.status, 'meas_water',
         jsonb_strip_nulls(jsonb_build_object('source_ref', m.source_ref, 'instrument_cycle_no', m.instrument_cycle_no)),
         'refresh_fact_measurement'
    from monitor.meas_water m
    join monitor.survey_cycle c on c.id = m.cycle_id
    join monitor.instrument i on i.id = m.instrument_id
    join monitor.instrument_type t on t.code = i.type_code
   where c.project_id = p_project_id and m.depth_from_top_m is not null

  union all
  select c.project_id, m.instrument_id, m.cycle_id, c.surveyed_at, i.type_code, t.measure_kind,
         v.quantity, v.value, v.unit, null::numeric, m.direction, m.status, 'meas_tilt',
         jsonb_strip_nulls(jsonb_build_object('source_ref', m.source_ref, 'instrument_cycle_no', m.instrument_cycle_no)),
         'refresh_fact_measurement'
    from monitor.meas_tilt m
    join monitor.survey_cycle c on c.id = m.cycle_id
    join monitor.instrument i on i.id = m.instrument_id
    join monitor.instrument_type t on t.code = i.type_code
    cross join lateral (
      values
        ('d_upper_mm'::text, m.d_upper_mm, 'mm'::text),
        ('d_lower_mm'::text, m.d_lower_mm, 'mm'::text),
        ('h_upper_m'::text, m.h_upper_m, 'm'::text),
        ('h_lower_m'::text, m.h_lower_m, 'm'::text)
    ) as v(quantity, value, unit)
   where c.project_id = p_project_id and v.value is not null

  union all
  select c.project_id, m.instrument_id, m.cycle_id, c.surveyed_at, i.type_code, t.measure_kind,
         v.quantity, v.value, 'mm', m.depth_m, null::text, m.status, 'meas_incl',
         jsonb_strip_nulls(jsonb_build_object('source_ref', m.source_ref, 'instrument_cycle_no', m.instrument_cycle_no)),
         'refresh_fact_measurement'
    from monitor.meas_incl m
    join monitor.survey_cycle c on c.id = m.cycle_id
    join monitor.instrument i on i.id = m.instrument_id
    join monitor.instrument_type t on t.code = i.type_code
    cross join lateral (
      values
        ('a_plus'::text, m.a_plus),
        ('a_minus'::text, m.a_minus),
        ('b_plus'::text, m.b_plus),
        ('b_minus'::text, m.b_minus)
    ) as v(quantity, value)
   where c.project_id = p_project_id and v.value is not null

  union all
  select c.project_id, m.instrument_id, m.cycle_id, c.surveyed_at, i.type_code, t.measure_kind,
         v.quantity, v.value, v.unit, null::numeric, null::text, m.status, 'meas_crack',
         jsonb_strip_nulls(jsonb_build_object(
           'source_ref', m.source_ref, 'instrument_cycle_no', m.instrument_cycle_no, 'method', m.method
         )),
         'refresh_fact_measurement'
    from monitor.meas_crack m
    join monitor.survey_cycle c on c.id = m.cycle_id
    join monitor.instrument i on i.id = m.instrument_id
    join monitor.instrument_type t on t.code = i.type_code
    cross join lateral (
      values
        ('length_mm'::text, m.length_mm, 'mm'::text),
        ('width_mm'::text, m.width_mm, 'mm'::text),
        ('elevation_m'::text, m.elevation_m, 'm'::text)
    ) as v(quantity, value, unit)
   where c.project_id = p_project_id and v.value is not null;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

grant execute on function monitor.refresh_fact_measurement(uuid) to drill_app;
grant select, insert, update, delete on monitor.fact_measurement to drill_app;
grant usage, select on all sequences in schema monitor to drill_app;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on monitor.fact_measurement from %I', r);
      execute format('revoke all on function monitor.refresh_fact_measurement(uuid) from %I', r);
    end if;
  end loop;
end $$;

alter table monitor.fact_measurement enable row level security;
alter table monitor.fact_measurement force row level security;
drop policy if exists drill_app_all on monitor.fact_measurement;
create policy drill_app_all on monitor.fact_measurement
  for all to drill_app using (true) with check (true);

commit;
