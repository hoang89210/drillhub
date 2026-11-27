#!/usr/bin/env bash
# Local migration checks (needs local PG17 + PostGIS, run as a sudo-capable user). Usage: bash scripts/test-migrations.sh
set -u
PSQL="sudo -u postgres psql -q -v ON_ERROR_STOP=1"
fresh() { sudo -u postgres psql -q -c "set client_min_messages=warning" -c "drop database if exists $1" -c "create database $1" >/dev/null; $PSQL -d $1 -c "create schema if not exists extensions; create extension if not exists postgis schema extensions;" >/dev/null; }
apply() { local db=$1; shift; for f in "$@"; do out=$($PSQL -d $db -f supabase/migrations/$f 2>&1); rc=$?; echo "$out" | grep -v NOTICE | grep . ; [ $rc -eq 0 ] || { echo "FAILED: $f"; return 1; }; done; }
for r in anon authenticated service_role; do sudo -u postgres psql -qc "do \$\$ begin if not exists (select from pg_roles where rolname='$r') then create role $r nologin; end if; end \$\$;"; done
echo "== A fresh 0001→0005, then all again (idempotent)"
fresh mig_a; apply mig_a 0001_drill_schema.sql 0002_drill_grants_rls.sql 0003_align_decisions.sql 0004_qa_pr2_fixes.sql 0005_admin_data_sources.sql 0001_drill_schema.sql 0002_drill_grants_rls.sql 0003_align_decisions.sql 0004_qa_pr2_fixes.sql 0005_admin_data_sources.sql && echo "A ok"
echo "== B engineer role exists before 0003"
fresh mig_b; apply mig_b 0001_drill_schema.sql 0002_drill_grants_rls.sql
$PSQL -d mig_b -c "insert into drill.app_user (email, password_hash, role) values ('e@x','x','engineer')"
apply mig_b 0003_align_decisions.sql 0004_qa_pr2_fixes.sql && $PSQL -At -d mig_b -c "select role from drill.app_user"
echo "== C duplicate sessions before 0003 -> clear error, schema unchanged"
fresh mig_c; apply mig_c 0001_drill_schema.sql 0002_drill_grants_rls.sql
$PSQL -d mig_c -c "insert into drill.project (code,name) values ('P','p'); insert into drill.borehole (project_id, code, location, design_depth_m) select id,'H',extensions.st_setsrid(extensions.st_makepoint(105,21),4326),10 from drill.project;
 insert into drill.drill_session (project_id,borehole_id,work_date,shift,depth_from_m,depth_to_m) select p.id,b.id,'2026-11-01','day',0,1 from drill.project p, drill.borehole b;
 insert into drill.drill_session (project_id,borehole_id,work_date,shift,depth_from_m,depth_to_m) select p.id,b.id,'2026-11-01','day',1,2 from drill.project p, drill.borehole b;" >/dev/null
apply mig_c 0003_align_decisions.sql 2>&1 | grep -o "0003: duplicate keys exist[^.]*" ; $PSQL -At -d mig_c -c "select count(*) from information_schema.columns where table_schema='drill' and table_name='drill_session' and column_name='ca'"
echo "== D new tables: RLS forced + policy + grants"
$PSQL -At -d mig_a -c "select c.relname, c.relrowsecurity, c.relforcerowsecurity, (select count(*) from pg_policy p where p.polrelid=c.oid and p.polname='drill_app_all'), has_table_privilege('drill_app', c.oid, 'INSERT'), has_table_privilege('anon', c.oid, 'SELECT') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='drill' and c.relkind='r' order by 1"
echo "== E partial DBs for degradation tests: mig_n (0001→0003, no 0004), mig_n4 (0001→0004, no 0005)"
fresh mig_n; apply mig_n 0001_drill_schema.sql 0002_drill_grants_rls.sql 0003_align_decisions.sql && echo "mig_n ok"
fresh mig_n4; apply mig_n4 0001_drill_schema.sql 0002_drill_grants_rls.sql 0003_align_decisions.sql 0004_qa_pr2_fixes.sql && echo "mig_n4 ok"
