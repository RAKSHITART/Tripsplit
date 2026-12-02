-- 0004: private expenses hardening. Run AFTER 0001-0003.
-- A private receipt must live under the owner's own folder, so a row can never point at someone else's file
-- (storage policies still enforce access; this makes forged paths impossible to even store).
alter table private_expenses add constraint pe_receipt_owner
  check (receipt_path is null or (receipt_path like owner_id::text || '/%' and receipt_path !~ '(^|/)\.\.(/|$)'));
create index private_expenses_owner_idx on private_expenses (owner_id, trip_id, spent_at desc);
