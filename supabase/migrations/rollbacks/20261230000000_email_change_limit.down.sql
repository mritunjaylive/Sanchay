-- ============================================================================
-- Rollback for 20261230000000_email_change_limit.sql
-- ============================================================================

drop trigger if exists trg_record_email_change_event on auth.users;
drop trigger if exists trg_enforce_email_change_limit on auth.users;

drop function if exists public.admin_grant_email_change_override(uuid, text);
drop function if exists public.get_email_change_eligibility();
drop function if exists public.record_email_change_event();
drop function if exists public.enforce_email_change_limit();
drop function if exists public.has_active_email_change_override(uuid);

drop table if exists public.email_change_overrides;
drop table if exists public.email_change_events;
