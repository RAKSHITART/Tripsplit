#!/bin/bash
# Starts: Postgres (emulated Supabase schema) -> PostgREST -> gateway -> OCR mock -> built Next.js app. Each runs in its own process group.
# Usage: tests/e2e/up.sh [nobuild] ; tests/e2e/down.sh      (TEST ONLY)
cd "$(dirname "$0")/../.."
bash tests/e2e/probe.sh >/dev/null 2>&1
export PGPASSWORD=pw DB=postgres://postgres:pw@localhost:5432/tripsplit_e2e SECRET="test-only-secret-at-least-32-characters-long"
BIN="${POSTGREST_BIN:-$HOME/.cache/tripsplit/postgrest}"
: > /tmp/e2e.pids
start() { setsid nohup "$@" >>/tmp/e2e-all.log 2>&1 < /dev/null & echo $! >> /tmp/e2e.pids; }
PGRST_DB_URI=$DB PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=$SECRET PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=3398 start "$BIN"
sleep 2
DATABASE_URL=$DB PGRST_URL=http://127.0.0.1:3398 JWT_SECRET=$SECRET start node tests/e2e/gateway.mjs
start node tests/e2e/ocr-mock.mjs
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=anon-placeholder
export OCR_PROVIDER=anthropic OCR_API_KEY=test-key OCR_API_URL=http://127.0.0.1:54399/v1/messages APP_TIMEZONE=Asia/Kolkata
export NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000   # required by production builds
if [ "$1" != "nobuild" ]; then npx next build >/tmp/e2e-build.log 2>&1 || { echo "BUILD FAILED"; tail -20 /tmp/e2e-build.log; exit 1; }; fi
start npx next start -p 3000 -H 127.0.0.1
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:3000/login && break; sleep 1; done
echo "stack up"
