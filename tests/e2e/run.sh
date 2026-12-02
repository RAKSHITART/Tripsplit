#!/bin/bash
# Full journey: starts the stack (Postgres + PostgREST + gateway + OCR mock + built app), runs tests/e2e/journey.test.ts, stops everything.
cd "$(dirname "$0")/../.."
trap 'bash tests/e2e/down.sh' EXIT
bash tests/e2e/up.sh "$@" || exit 1
TRIPSPLIT_E2E=1 npx vitest run tests/e2e/journey.test.ts --reporter=verbose --testTimeout=180000 --hookTimeout=60000 --no-file-parallelism
TRIPSPLIT_E2E=1 npx vitest run tests/e2e/seed.test.ts --reporter=verbose --testTimeout=120000 --no-file-parallelism
