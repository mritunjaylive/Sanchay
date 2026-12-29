-- ============================================================================
-- Rollback for 20261231000000_harden_email_change_grants.sql
-- Note: Reverting restores looser execute grants on anon/authenticated and is
-- not recommended on production.
-- ============================================================================

grant execute on function public.has_active_email_change_override(uuid) to service_role;
grant execute on function public.get_email_change_eligibility() to authenticated;
grant execute on function public.admin_grant_email_change_override(uuid, text) to authenticated, service_role;
