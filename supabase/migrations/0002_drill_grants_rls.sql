-- Grants + RLS for schema drill. Only drill_app gets access; anon/authenticated get nothing.
-- App auth is done server-side (Next.js, SESSION_SECRET); DB access only via drill_app over the pooler.

revoke all on all tables in schema drill from public, anon, authenticated;
revoke all on all sequences in schema drill from public, anon, authenticated;
revoke all on all functions in schema drill from public, anon, authenticated;

grant select, insert, update, delete on all tables in schema drill to drill_app;
grant usage, select on all sequences in schema drill to drill_app;

-- future tables created by postgres in schema drill: drill_app only
alter default privileges for role postgres in schema drill
  grant select, insert, update, delete on tables to drill_app;
alter default privileges for role postgres in schema drill
  grant usage, select on sequences to drill_app;
alter default privileges for role postgres in schema drill
  revoke all on tables from anon, authenticated, public;
alter default privileges for role postgres in schema drill
  revoke all on sequences from anon, authenticated, public;
alter default privileges for role postgres in schema drill
  revoke execute on functions from anon, authenticated, public;

-- RLS on every drill table; single policy for drill_app (server role). No anon/authenticated policies.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'drill' loop
    execute format('alter table drill.%I enable row level security', t.tablename);
    execute format('alter table drill.%I force row level security', t.tablename);
    execute format('drop policy if exists drill_app_all on drill.%I', t.tablename);
    execute format('create policy drill_app_all on drill.%I for all to drill_app using (true) with check (true)', t.tablename);
  end loop;
end $$;

-- app_user: password hashes readable by server only (already only drill_app). Keep as is.
