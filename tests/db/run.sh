#!/bin/bash
# Usage: tests/db/run.sh ["migration1.sql migration2.sql ..."]
# Starts a local PostgreSQL 16 with an emulated Supabase (tests/db/stub.sql), applies migrations, starts PostgREST if available
# (the same HTTP API layer Supabase uses) and runs tests/db.test.ts + tests/api.test.ts. TEST ONLY - never point this at real data.
set -e
cd "$(dirname "$0")/../.."
pg_ctlcluster 16 main start 2>/dev/null || true
sleep 2
su postgres -c "psql -qc \"alter user postgres password 'pw'\"" >/dev/null
export PGPASSWORD=pw
P="psql -h localhost -U postgres -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists tripsplit_test" -c "create database tripsplit_test"
$P -d tripsplit_test -f tests/db/stub.sql
for f in ${1:-supabase/migrations/*.sql}; do echo "apply $f"; $P -d tripsplit_test -f "$f"; done
export TRIPSPLIT_TEST_DB=postgres://postgres:pw@localhost:5432/tripsplit_test
SECRET="test-only-secret-at-least-32-characters-long"
BIN="${POSTGREST_BIN:-$HOME/.cache/tripsplit/postgrest}"
if [ ! -x "$BIN" ]; then
  mkdir -p "$(dirname "$BIN")"
  curl -fsSL -m 120 https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-linux-static-x64.tar.xz 2>/dev/null | tar -xJ -C "$(dirname "$BIN")" 2>/dev/null || true
fi
if [ -x "$BIN" ]; then
  PGRST_DB_URI="$TRIPSPLIT_TEST_DB" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SECRET" PGRST_DB_PRE_REQUEST=public.require_mfa \
    PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=3399 "$BIN" >/tmp/postgrest.log 2>&1 &
  trap 'kill $! 2>/dev/null' EXIT
  sleep 3
  export TRIPSPLIT_TEST_API=http://127.0.0.1:3399 TRIPSPLIT_TEST_JWT_SECRET="$SECRET"
else
  echo "NOTE: PostgREST not available -> tests/api.test.ts will be SKIPPED"
fi
npx vitest run ${TESTS:-tests/db.test.ts tests/api.test.ts} --no-file-parallelism --reporter=verbose
