-- DrillHub 0008 (M3): real-user project membership + external portal access.
-- ADDITIVE + IDEMPOTENT. Schema `monitor` only. No drill.* writes, no amc_*.
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'drill_app') then
    raise exception '0008: role drill_app does not exist';
  end if;
end $$;

set local search_path = monitor, pg_catalog;

-- User identity is the email in drill.app_user (no cross-schema FK; server validates).
create table if not exists monitor.project_member (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references monitor.project(id) on delete cascade,
  user_email text not null check (length(user_email) between 3 and 200),
  role text not null default 'viewer' check (role in ('viewer', 'monitoring', 'pm_supervision', 'contractor')),
  created_by text,
  created_at timestamptz not null default now(),
  unique (project_id, user_email)
);
create index if not exists project_member_user_idx on monitor.project_member (user_email, project_id);

grant usage on schema monitor to drill_app;
grant select, insert, update, delete on all tables in schema monitor to drill_app;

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
