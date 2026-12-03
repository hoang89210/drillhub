#!/usr/bin/env bash
# Local migration checks (needs local PG17 + PostGIS for the legacy drill files, sudo-capable user).
# Usage: bash scripts/test-migrations.sh
# Databases it (re)creates — all disposable, local only:
#   mig_a  0001→0004, everything applied twice             (integration tests: auth live)
#   mig_p  prod TODAY: 0001→0004, then drill business tables dropped -> only app_user, login_attempt, revoked_session
#   mig_n  0001→0003 without 0004                           (auth tables missing -> degrade)
set -u
PSQL="sudo -u postgres psql -q -v ON_ERROR_STOP=1"
DRILL="0001_drill_schema.sql 0002_drill_grants_rls.sql 0003_align_decisions.sql 0004_qa_pr2_fixes.sql"
MONITOR="0006_monitor_schema.sql 0007_monitor_field.sql 0008_monitor_access.sql 0009_monitor_fact.sql"
fresh() { sudo -u postgres psql -q -c "set client_min_messages=warning" -c "drop database if exists $1" -c "create database $1" >/dev/null; $PSQL -d $1 -c "create schema if not exists extensions; create extension if not exists postgis schema extensions;" >/dev/null; }
apply() { local db=$1; shift; for f in "$@"; do out=$($PSQL -d $db -f supabase/migrations/$f 2>&1); rc=$?; echo "$out" | grep -v NOTICE | grep . ; [ $rc -eq 0 ] || { echo "FAILED: $f on $db"; return 1; }; done; }
FAIL=0
for r in anon authenticated service_role drill_app; do sudo -u postgres psql -qc "do \$\$ begin if not exists (select from pg_roles where rolname='$r') then create role $r nologin; end if; end \$\$;"; done

echo "== A fresh 0001→0004 + 0006 + 0007, then all again (idempotent)"
fresh mig_a; apply mig_a $DRILL $MONITOR $DRILL $MONITOR && echo "A ok" || FAIL=1

prod_drop() { $PSQL -d $1 -c "set client_min_messages=warning" -c "do \$\$ declare t text; begin for t in select tablename from pg_tables where schemaname='drill' and tablename not in ('app_user','login_attempt','revoked_session') loop execute format('drop table if exists drill.%I cascade', t); end loop; end \$\$;"; }
drill_left() { $PSQL -At -d $1 -c "select string_agg(tablename, ',' order by tablename) from pg_tables where schemaname='drill'"; }
echo "== P prod today: drill business tables dropped, only the 3 auth tables"
fresh mig_p; apply mig_p $DRILL $MONITOR && prod_drop mig_p && echo "P ok: drill tables left = $(drill_left mig_p)" || FAIL=1
echo "== N degrade database"
fresh mig_n; apply mig_n 0001_drill_schema.sql 0002_drill_grants_rls.sql 0003_align_decisions.sql && echo "N ok (no 0004)" || FAIL=1

echo "== D every drill table: RLS forced + policy drill_app_all + drill_app INSERT, anon has no SELECT"
BAD=$($PSQL -At -d mig_a -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='drill' and c.relkind='r' and not (c.relrowsecurity and c.relforcerowsecurity and has_table_privilege('drill_app', c.oid, 'INSERT') and not has_table_privilege('anon', c.oid, 'SELECT') and exists (select 1 from pg_policy p where p.polrelid=c.oid and p.polname='drill_app_all'))")
echo "amc tables touched=$($PSQL -At -d mig_a -c "select count(*) from pg_tables where tablename like 'amc\_%'")"
[ "$BAD" = "0" ] && echo "D ok" || { echo "D FAILED ($BAD tables)"; FAIL=1; }

echo "== M monitor: 29 tables (M1 24 + M2 3 + M3 1 + fact 1), RLS forced, drill_app allowed, anon denied, no amc_* / reading"
BADM=$($PSQL -At -d mig_a -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='monitor' and c.relkind='r' and not (c.relrowsecurity and c.relforcerowsecurity and has_table_privilege('drill_app', c.oid, 'INSERT') and not has_table_privilege('anon', c.oid, 'SELECT') and exists (select 1 from pg_policy p where p.polrelid=c.oid and p.polname='drill_app_all'))")
NT=$($PSQL -At -d mig_a -c "select count(*) from pg_tables where schemaname='monitor'")
echo "monitor tables=$NT (expected 29), bad RLS=$BADM"
[ "$NT" = "29" ] && [ "$BADM" = "0" ] && echo "M ok" || { echo "M FAILED"; FAIL=1; }
[ "$($PSQL -At -d mig_a -c "select count(*) from pg_tables where schemaname='monitor' and tablename='reading'")" = "0" ] || { echo "reading table still present"; FAIL=1; }
exit $FAIL
