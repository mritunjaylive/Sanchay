-- ============================================================================
-- Rollback for 20261229000000_usernames.sql
--
-- Note: Restore sync_table_columns(), sync_push(), and delete_user_data() to
-- their 20261228000000_avatar_sync / 20261227150000_subscription_decisions
-- definitions first if reverting a live database with active sync clients.
-- ============================================================================

drop trigger if exists trg_guard_profile_username_write on public.profiles;
drop trigger if exists trg_archive_profile_username_on_delete on public.profiles;

drop function if exists public.admin_assign_username(uuid, text, text);
drop function if exists public.lookup_username(text);
drop function if exists public.claim_or_change_username(text);
drop function if exists public.archive_profile_username_on_delete();
drop function if exists public.guard_profile_username_write();

drop index if exists public.idx_profiles_username_norm_l_unique;
drop index if exists public.idx_profiles_username_norm_i_unique;

alter table public.profiles
  drop constraint if exists profiles_username_format_check,
  drop column if exists username,
  drop column if exists username_changed_at;

drop table if exists public.username_admin_audit;
drop table if exists public.username_lookup_log;
drop table if exists public.username_claim_log;
drop table if exists public.username_history;
drop table if exists public.reserved_usernames;

drop function if exists public.normalize_username_alt_i(text);
drop function if exists public.normalize_username(text);
