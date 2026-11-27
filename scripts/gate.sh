#!/usr/bin/env bash
# Pre-push gate: typecheck, lint, unit tests, production build. Usage: bash scripts/gate.sh && git push
set -euo pipefail
npx tsc --noEmit
npm run -s lint
npx vitest run --reporter=dot
npm run -s build >/tmp/gate-build.log 2>&1 || { tail -40 /tmp/gate-build.log; exit 1; }
echo "GATE OK"
