set -e; cd "$(dirname "$0")/../.."
pg_ctlcluster 16 main start 2>/dev/null || true; sleep 1
export PGPASSWORD=pw; P="psql -h localhost -U postgres -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists tripsplit_e2e with (force)" -c "create database tripsplit_e2e"; $P -d tripsplit_e2e -f tests/db/stub.sql
for f in supabase/migrations/*.sql; do $P -d tripsplit_e2e -f $f; done
[ -n "$EXTRA_SQL" ] && $P -d tripsplit_e2e -f "$EXTRA_SQL"
