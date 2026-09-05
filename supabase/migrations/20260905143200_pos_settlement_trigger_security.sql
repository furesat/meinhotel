-- The check guard inserts the immutable cash/card payment inside the same
-- transaction as the check settlement. Payments may have stricter direct-insert
-- RLS than POS checks, so the trigger function must execute with owner privileges.
-- It still authenticates auth.uid() and enforces the explicit POS role matrix
-- before any write. The function is not exposed as an RPC.

begin;

alter function public.pos_guard_check_write() security definer;
alter function public.pos_guard_check_write() set search_path = public, pg_temp;
revoke all on function public.pos_guard_check_write() from public,anon,authenticated,service_role;

commit;
