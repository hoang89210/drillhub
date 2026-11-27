#!/usr/bin/env bash
# Pre-push gate: typecheck, lint, unit tests, production build. Usage: bash scripts/gate.sh && git push
set -euo pipefail
npx tsc --noEmit
npm run -s lint
# integration tests against local PG17 when available (scripts/test-migrations.sh prepares the mig_* databases)
if [ -z "${TEST_DATABASE_URL:-}" ] && command -v pg_isready >/dev/null && pg_isready -q -h 127.0.0.1 -p 5432; then
  L=postgres://drill_app:localtest@127.0.0.1:5432
  export TEST_DATABASE_URL=$L/mig_a TEST_DATABASE_URL_NO0004=$L/mig_n TEST_DATABASE_URL_PROD_AUTH_ONLY=$L/mig_p TEST_DATABASE_URL_PROD_MONITOR=$L/mig_s TEST_DATABASE_URL_MONITOR_ONLY=$L/mig_c
fi
npx vitest run --reporter=dot
npm run -s build >/tmp/gate-build.log 2>&1 || { tail -40 /tmp/gate-build.log; exit 1; }
echo "GATE OK"
