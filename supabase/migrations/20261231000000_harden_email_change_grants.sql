-- ============================================================================
-- Sanchay: Harden EXECUTE grants on email-change helper & RPC functions
-- Migration: 20261231000000_harden_email_change_grants.sql
--
-- Does NOT modify 20261230000000_email_change_limit.sql.
-- Explicitly revokes EXECUTE from `anon` (and `authenticated` for the internal
-- trigger helper) because Supabase default privileges can grant EXECUTE to
-- `anon` and `authenticated` unless revoked explicitly.
--
-- Rollback: supabase/migrations/rollbacks/20261231000000_harden_email_change_grants.down.sql
-- ============================================================================

revoke execute on function public.has_active_email_change_override(uuid) from public, anon, authenticated;
grant execute on function public.has_active_email_change_override(uuid) to service_role;

revoke execute on function public.get_email_change_eligibility() from public, anon;
grant execute on function public.get_email_change_eligibility() to authenticated, service_role;

revoke execute on function public.admin_grant_email_change_override(uuid, text) from public, anon;
grant execute on function public.admin_grant_email_change_override(uuid, text) to authenticated, service_role;
