#!/bin/bash
# Migration safety tests (TEST ONLY): fresh apply, apply TWICE, out-of-order guard, verify.sql, and UPGRADING a database that already ran the ORIGINAL
# (pre-fix) migrations on a Supabase-like setup (pgcrypto in the "extensions" schema, a user who signed up before migrating).
cd "$(dirname "$0")/../.."
export PGPASSWORD=pw; P="psql -h localhost -U postgres -v ON_ERROR_STOP=1 -q"; fail=0
pg_ctlcluster 16 main start 2>/dev/null || true; sleep 1
ok() { echo "  PASS  $1"; }; bad() { echo "  FAIL  $1"; fail=1; }
fresh() { $P -d postgres -c "drop database if exists $1 with (force)" -c "create database $1" 2>/dev/null; $P -d $1 -f tests/db/stub.sql; }
verify() { $P -d "$1" -At -F'|' -f supabase/verify.sql | head -1; }
M=(supabase/migrations/*.sql)
echo "1) fresh database, no extensions at all"; fresh mig_fresh; for f in "${M[@]}"; do $P -d mig_fresh -f $f 2>/dev/null || bad "$f failed on a fresh database"; done
r=$(verify mig_fresh); [[ "$r" == ALL\ CHECKS\ PASSED* ]] && ok "verify.sql: $r" || { bad "verify.sql: $r"; $P -d mig_fresh -At -F' | ' -f supabase/verify.sql | grep PROBLEM | head -8; }
echo "2) run every migration a SECOND and THIRD time (idempotent)"; for round in 2 3; do for f in "${M[@]}"; do $P -d mig_fresh -f $f 2>/tmp/mig_err.txt || { bad "$f failed on repeat run $round: $(head -2 /tmp/mig_err.txt)"; }; done; done
r=$(verify mig_fresh); [[ "$r" == ALL\ CHECKS\ PASSED* ]] && ok "after repeats: $r" || bad "after repeats: $r"
echo "2b) re-running ANY single older file, then 0007, leaves a correct database (no superseded objects come back)"
for f in "${M[@]:0:6}"; do $P -d mig_fresh -f $f 2>/dev/null || bad "single re-run of $f failed"; $P -d mig_fresh -f ${M[6]} 2>/dev/null || bad "0007 after $f failed"; r=$(verify mig_fresh); [[ "$r" == ALL\ CHECKS\ PASSED* ]] || bad "after re-running $(basename $f) then 0007: $r"; done; ok "6 single-file re-runs followed by 0007 all verified"
echo "3) out of order is refused with a clear message"; fresh mig_order; $P -d mig_order -f ${M[0]} 2>/dev/null; out=$($P -d mig_order -f ${M[3]} 2>&1); echo "$out" | grep -q "Run supabase/migrations/0003_shared_expenses.sql first" && ok "0004 before 0003 -> clear error" || bad "no clear order error: $out"
echo "4) verify.sql reports problems on an empty database"; fresh mig_empty; r=$($P -d mig_empty -At -F"|" -f supabase/verify.sql 2>&1 | grep -c "^PROBLEM"); [ "$r" -gt 5 ] && ok "empty database: $r problem rows reported" || bad "verify.sql did not flag an empty database"
echo "5) UPGRADE: database that already ran the original migrations (Supabase-like), with existing data"
$P -d postgres -c "drop database if exists mig_legacy with (force)" -c "create database mig_legacy" 2>/dev/null
$P -d mig_legacy -c "create schema extensions" -c "create extension pgcrypto with schema extensions" -f tests/db/stub.sql
$P -d mig_legacy -c "insert into auth.users(id,email,raw_user_meta_data) values('11111111-1111-1111-1111-111111111111','early@example.test','{\"display_name\":\"Early Bird\"}')"
for f in tests/db/legacy/*.sql; do PGOPTIONS="-c search_path=public,extensions" $P -d mig_legacy -f $f 2>/dev/null || bad "legacy $f"; done
$P -d mig_legacy -c "insert into auth.users(id,email,raw_user_meta_data) values('22222222-2222-2222-2222-222222222222','late@example.test','{\"display_name\":\"Late\"}')"
as() { printf "begin;\nset local role authenticated;\n\\\\o /dev/null\nselect set_config('request.jwt.claims','{\"sub\":\"%s\",\"role\":\"authenticated\"}',true);\n\\\\o\n%s\ncommit;\n" "$1" "$2" | $P -d mig_legacy -At 2>&1 | tail -1; }
TID=$(as 22222222-2222-2222-2222-222222222222 "select create_trip('Old trip','Goa','INR');")
[ -n "$TID" ] && ok "legacy trip created before the upgrade ($TID)" || bad "could not create legacy trip"
$P -d mig_legacy -c "insert into shared_expenses(trip_id,title,amount_minor,split_method,payer_id,created_by) values('$TID','Old dinner',5000,'equal','22222222-2222-2222-2222-222222222222','22222222-2222-2222-2222-222222222222')" 2>/dev/null
for f in "${M[@]}"; do $P -d mig_legacy -f $f 2>/tmp/mig_err.txt || bad "upgrade $f failed: $(head -2 /tmp/mig_err.txt)"; done
r=$(verify mig_legacy); [[ "$r" == ALL\ CHECKS\ PASSED* ]] && ok "upgraded database passes verify.sql: $r" || { bad "upgraded: $r"; $P -d mig_legacy -At -F' | ' -f supabase/verify.sql | grep PROBLEM | head -8; }
[ "$($P -d mig_legacy -At -c "select count(*) from trips where id='$TID'")" = "1" ] && [ "$($P -d mig_legacy -At -c "select count(*) from shared_expenses where title='Old dinner'")" = "1" ] && ok "existing trip and expense survived the upgrade" || bad "data lost in upgrade"
[ "$($P -d mig_legacy -At -c "select count(*) from profiles where id='11111111-1111-1111-1111-111111111111'")" = "1" ] && ok "user who signed up BEFORE migrating now has a profile" || bad "early user still has no profile"
E=$(as 11111111-1111-1111-1111-111111111111 "select create_trip('Early trip','Hampi','INR','2026-12-01','2026-12-05','Winter trip');"); [[ "$E" =~ ^[0-9a-f-]{36}$ ]] && ok "early user can create a trip (Problem A fixed)" || bad "early user cannot create a trip: $E"
R=$(as 22222222-2222-2222-2222-222222222222 "select length(regenerate_invite('$TID', true));"); [ "$R" = "24" ] && ok "regenerate_invite works on Supabase-like database (Problem B fixed)" || bad "regenerate_invite: $R"
as 22222222-2222-2222-2222-222222222222 "select revoke_invite('$TID');" >/dev/null; [ "$($P -d mig_legacy -At -c "select invite_active from trips where id='$TID'")" = "f" ] && ok "revoke_invite works" || bad "revoke_invite did not revoke"
[ $fail -eq 0 ] && echo "ALL MIGRATION CHECKS PASSED" || { echo "MIGRATION CHECKS FAILED"; exit 1; }
