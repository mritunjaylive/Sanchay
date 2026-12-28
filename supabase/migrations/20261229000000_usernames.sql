-- ============================================================================
-- Sanchay: Server-Enforced Usernames & Reserved List
-- Migration: 20261229000000_usernames.sql
--
-- Features:
-- 1. Nullable `username` and `username_changed_at` on `public.profiles`.
--    - Format check: 3-20 chars, `[a-z][a-z0-9_]*`, no trailing `_`, no `__`.
--    - TWO unique partial indexes (`normalize_username` 1->l AND
--      `normalize_username_alt_i` 1->i) prevent look-alike collisions at the
--      database level even under concurrent claims.
--    - `BEFORE INSERT OR UPDATE` trigger blocks ONLY changes to username /
--      username_changed_at outside server RPCs; normal profile inserts and
--      display_name / currency / avatar updates continue to work.
-- 2. Keeps `public.sync_table_columns()` in sync with the schema (satisfies
--    `supabase/tests/04_sync_columns.sql`) while `sync_push()` strips
--    `username` and `username_changed_at` on `profiles` so:
--    - Older clients omitting those fields keep syncing cleanly.
--    - Clients cannot overwrite username fields via `sync_push()`.
-- 3. Server-only `public.reserved_usernames` (all 11 groups + draft offensive
--    list marked for review) — never shipped in the client bundle.
-- 4. Permanent `public.username_history` with NO cascade delete
--    (`original_user_id ... on delete set null`) + `BEFORE DELETE` trigger on
--    `profiles` + explicit archiving in `delete_user_data()` so deleted
--    accounts' handles remain reserved forever (only minimal hash/handle kept).
-- 5. Rate-limited claim (`claim_or_change_username`, 10/hr) and exact-match
--    lookup (`lookup_username`, 20/hr). Both log attempts and return JSONB
--    denials instead of raising exceptions so rate-limit rows commit!
-- 6. Audited `admin_assign_username()` checking JWT `app_metadata.role = 'admin'`
--    (NOT non-existent `profiles.is_admin`) or `service_role`.
--
-- NO username login: sign-in and password reset stay email-only.
-- Rollback: supabase/migrations/rollbacks/20261229000000_usernames.down.sql
-- ============================================================================

-- ── 1. Normalization helpers & profile columns ──────────────────────────────
create or replace function public.normalize_username(p_raw text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select translate(
    replace(lower(ltrim(trim(coalesce(p_raw, '')), '@')), '_', ''),
    '013457',
    'oleast'
  );
$$;

create or replace function public.normalize_username_alt_i(p_raw text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select translate(
    replace(lower(ltrim(trim(coalesce(p_raw, '')), '@')), '_', ''),
    '013457',
    'oieast'
  );
$$;

alter table public.profiles
  add column if not exists username text,
  add column if not exists username_changed_at timestamptz;

alter table public.profiles
  drop constraint if exists profiles_username_format_check;

alter table public.profiles
  add constraint profiles_username_format_check
  check (
    username is null
    or (
      username ~ '^[a-z][a-z0-9_]{2,19}$'
      and right(username, 1) <> '_'
      and position('__' in username) = 0
    )
  );

-- Two DB-level unique partial indexes stop 1/l and 1/i look-alikes even under
-- concurrent claims (zero race window).
create unique index if not exists idx_profiles_username_norm_l_unique
  on public.profiles (public.normalize_username(username))
  where username is not null;

create unique index if not exists idx_profiles_username_norm_i_unique
  on public.profiles (public.normalize_username_alt_i(username))
  where username is not null;

-- Guard ONLY changes to username / username_changed_at on INSERT and UPDATE.
-- Normal profile inserts (username = null) and updates to display_name,
-- currency, avatar, theme, etc. always pass untouched.
create or replace function public.guard_profile_username_write()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_setting('sanchay.username_rpc', true) = 'true' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.username is not null or new.username_changed_at is not null then
      raise exception 'Username can only be set via server RPC'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.username is distinct from old.username
       or new.username_changed_at is distinct from old.username_changed_at then
      raise exception 'Username can only be changed via server RPC'
        using errcode = '42501';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_username_write on public.profiles;
create trigger trg_guard_profile_username_write
  before insert or update on public.profiles
  for each row
  execute function public.guard_profile_username_write();

-- ── 2. Server-only reserved usernames table ─────────────────────────────────
create table if not exists public.reserved_usernames (
  norm_name text primary key,
  norm_alt_i text not null,
  category text not null,
  raw_example text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_reserved_usernames_alt_i
  on public.reserved_usernames (norm_alt_i);

alter table public.reserved_usernames enable row level security;
revoke all on public.reserved_usernames from anon, authenticated;
grant select, insert, delete on public.reserved_usernames to service_role;

insert into public.reserved_usernames (norm_name, norm_alt_i, category, raw_example)
select distinct
  public.normalize_username(v.name),
  public.normalize_username_alt_i(v.name),
  v.cat,
  v.name
from (values
  -- Brand and product
  ('sanchay', 'brand'), ('sanchayapp', 'brand'), ('sanchay_app', 'brand'),
  ('sanchayofficial', 'brand'), ('sanchay_official', 'brand'), ('sanchayteam', 'brand'),
  ('sanchay_team', 'brand'), ('sanchaysupport', 'brand'), ('sanchay_support', 'brand'),
  ('sanchayhelp', 'brand'), ('sanchayadmin', 'brand'), ('sanchaypay', 'brand'),
  ('sanchaybank', 'brand'), ('sanchaywallet', 'brand'), ('sanchayteller', 'brand'),
  ('sanchaybot', 'brand'), ('sanchaycare', 'brand'), ('sanchaysecurity', 'brand'),
  ('getsanchay', 'brand'), ('mysanchay', 'brand'), ('the_sanchay', 'brand'),
  ('mritunjay', 'brand'), ('mritunjaylive', 'brand'),
  -- Staff and authority
  ('admin', 'staff'), ('admins', 'staff'), ('administrator', 'staff'),
  ('administrators', 'staff'), ('root', 'staff'), ('superuser', 'staff'),
  ('super_user', 'staff'), ('superadmin', 'staff'), ('sysadmin', 'staff'),
  ('system', 'staff'), ('sysop', 'staff'), ('moderator', 'staff'),
  ('moderators', 'staff'), ('mod', 'staff'), ('mods', 'staff'),
  ('owner', 'staff'), ('founder', 'staff'), ('cofounder', 'staff'),
  ('ceo', 'staff'), ('cto', 'staff'), ('cfo', 'staff'), ('staff', 'staff'),
  ('team', 'staff'), ('employee', 'staff'), ('official', 'staff'),
  ('officials', 'staff'), ('verified', 'staff'), ('manager', 'staff'),
  ('supervisor', 'staff'), ('operator', 'staff'), ('developer', 'staff'),
  ('developers', 'staff'), ('dev', 'staff'), ('devs', 'staff'),
  ('engineer', 'staff'), ('maintainer', 'staff'), ('auditor', 'staff'),
  ('compliance', 'staff'), ('legal', 'staff'),
  -- Support and contact
  ('support', 'support'), ('helpdesk', 'support'), ('help_desk', 'support'),
  ('help', 'support'), ('helpline', 'support'), ('customercare', 'support'),
  ('customer_care', 'support'), ('customersupport', 'support'), ('customer_support', 'support'),
  ('service', 'support'), ('services', 'support'), ('contact', 'support'),
  ('contactus', 'support'), ('contact_us', 'support'), ('feedback', 'support'),
  ('complaint', 'support'), ('complaints', 'support'), ('grievance', 'support'),
  ('appeal', 'support'), ('appeals', 'support'), ('ticket', 'support'),
  ('tickets', 'support'), ('report', 'support'), ('reports', 'support'),
  ('abuse', 'support'), ('enquiry', 'support'), ('info', 'support'),
  ('information', 'support'),
  -- Security and trust
  ('security', 'security'), ('secure', 'security'), ('safety', 'security'),
  ('trust', 'security'), ('trustandsafety', 'security'), ('privacy', 'security'),
  ('fraud', 'security'), ('antifraud', 'security'), ('phishing', 'security'),
  ('scam', 'security'), ('spam', 'security'), ('verify', 'security'),
  ('verification', 'security'), ('authenticate', 'security'), ('authentication', 'security'),
  ('auth', 'security'), ('authorize', 'security'), ('password', 'security'),
  ('passwd', 'security'), ('reset', 'security'), ('recovery', 'security'),
  ('recover', 'security'), ('otp', 'security'), ('pin', 'security'),
  ('token', 'security'), ('session', 'security'), ('secret', 'security'),
  ('apikey', 'security'), ('api_key', 'security'), ('credential', 'security'),
  ('credentials', 'security'), ('encryption', 'security'), ('backup', 'security'),
  ('restore', 'security'),
  -- Account and access
  ('account', 'account'), ('accounts', 'account'), ('login', 'account'),
  ('logout', 'account'), ('log_in', 'account'), ('log_out', 'account'),
  ('signin', 'account'), ('sign_in', 'account'), ('signout', 'account'),
  ('sign_out', 'account'), ('signup', 'account'), ('sign_up', 'account'),
  ('register', 'account'), ('registration', 'account'), ('onboarding', 'account'),
  ('invite', 'account'), ('invites', 'account'), ('invitation', 'account'),
  ('join', 'account'), ('leave', 'account'), ('delete', 'account'),
  ('deleted', 'account'), ('remove', 'account'), ('removed', 'account'),
  ('banned', 'account'), ('suspended', 'account'), ('blocked', 'account'),
  ('disabled', 'account'), ('deactivated', 'account'), ('anonymous', 'account'),
  ('anon', 'account'), ('guest', 'account'), ('visitor', 'account'),
  ('user', 'account'), ('users', 'account'), ('username', 'account'),
  ('usernames', 'account'), ('member', 'account'), ('members', 'account'),
  ('profile', 'account'), ('profiles', 'account'), ('avatar', 'account'),
  ('email', 'account'),
  -- App routes and features
  ('home', 'route'), ('dashboard', 'route'), ('transaction', 'route'),
  ('transactions', 'route'), ('budget', 'route'), ('budgets', 'route'),
  ('bill', 'route'), ('bills', 'route'), ('loan', 'route'), ('loans', 'route'),
  ('goal', 'route'), ('goals', 'route'), ('people', 'route'), ('person', 'route'),
  ('category', 'route'), ('categories', 'route'), ('stats', 'route'),
  ('calendar', 'route'), ('import', 'route'), ('export', 'route'),
  ('trash', 'route'), ('settings', 'route'), ('search', 'route'),
  ('notification', 'route'), ('notifications', 'route'), ('sync', 'route'),
  ('data', 'route'), ('plan', 'route'), ('insights', 'route'),
  ('forecast', 'route'), ('summary', 'route'), ('trends', 'route'),
  ('networth', 'route'), ('net_worth', 'route'), ('cashback', 'route'),
  ('reconcile', 'route'), ('reconciliation', 'route'), ('subscription', 'route'),
  ('subscriptions', 'route'), ('recap', 'route'), ('statement', 'route'),
  ('statements', 'route'), ('receipt', 'route'), ('receipts', 'route'),
  -- Household
  ('household', 'household'), ('households', 'household'), ('family', 'household'),
  ('families', 'household'), ('joint', 'household'), ('shared', 'household'),
  ('sharing', 'household'), ('group', 'household'), ('groups', 'household'),
  ('partner', 'household'), ('spouse', 'household'), ('parent', 'household'),
  ('child', 'household'), ('admin_member', 'household'), ('household_admin', 'household'),
  ('household_owner', 'household'),
  -- Money and institutions
  ('bank', 'finance'), ('banks', 'finance'), ('banking', 'finance'),
  ('pay', 'finance'), ('payment', 'finance'), ('payments', 'finance'),
  ('payout', 'finance'), ('wallet', 'finance'), ('upi', 'finance'),
  ('bhim', 'finance'), ('rupay', 'finance'), ('paytm', 'finance'),
  ('phonepe', 'finance'), ('gpay', 'finance'), ('googlepay', 'finance'),
  ('amazonpay', 'finance'), ('paypal', 'finance'), ('visa', 'finance'),
  ('mastercard', 'finance'), ('rbi', 'finance'), ('sebi', 'finance'),
  ('npci', 'finance'), ('irdai', 'finance'), ('incometax', 'finance'),
  ('income_tax', 'finance'), ('gst', 'finance'), ('uidai', 'finance'),
  ('aadhaar', 'finance'), ('government', 'finance'), ('govt', 'finance'),
  ('police', 'finance'), ('cybercrime', 'finance'), ('sbi', 'finance'),
  ('hdfc', 'finance'), ('hdfcbank', 'finance'), ('icici', 'finance'),
  ('icicibank', 'finance'), ('axis', 'finance'), ('axisbank', 'finance'),
  ('kotak', 'finance'), ('pnb', 'finance'), ('refund', 'finance'),
  ('refunds', 'finance'), ('reward', 'finance'), ('rewards', 'finance'),
  ('prize', 'finance'), ('lottery', 'finance'), ('billing', 'finance'),
  ('invoice', 'finance'), ('finance', 'finance'), ('loanoffer', 'finance'),
  -- Technical
  ('api', 'tech'), ('www', 'tech'), ('web', 'tech'), ('app', 'tech'),
  ('apps', 'tech'), ('mail', 'tech'), ('smtp', 'tech'), ('imap', 'tech'),
  ('ftp', 'tech'), ('dns', 'tech'), ('cdn', 'tech'), ('static', 'tech'),
  ('assets', 'tech'), ('server', 'tech'), ('servers', 'tech'), ('host', 'tech'),
  ('localhost', 'tech'), ('database', 'tech'), ('admin_api', 'tech'),
  ('graphql', 'tech'), ('webhook', 'tech'), ('webhooks', 'tech'),
  ('status', 'tech'), ('health', 'tech'), ('config', 'tech'), ('debug', 'tech'),
  ('test', 'tech'), ('tests', 'tech'), ('testing', 'tech'), ('demo', 'tech'),
  ('sample', 'tech'), ('example', 'tech'), ('staging', 'tech'),
  ('production', 'tech'), ('null', 'tech'), ('undefined', 'tech'),
  ('none', 'tech'), ('nan', 'tech'), ('true', 'tech'), ('false', 'tech'),
  ('void', 'tech'), ('anyone', 'tech'), ('nobody', 'tech'),
  ('everyone', 'tech'), ('everybody', 'tech'), ('all', 'tech'),
  ('self', 'tech'), ('mine', 'tech'), ('you', 'tech'),
  -- Messaging addresses
  ('noreply', 'messaging'), ('no_reply', 'messaging'), ('donotreply', 'messaging'),
  ('do_not_reply', 'messaging'), ('postmaster', 'messaging'), ('webmaster', 'messaging'),
  ('hostmaster', 'messaging'), ('mailer', 'messaging'), ('daemon', 'messaging'),
  ('mailer_daemon', 'messaging'), ('newsletter', 'messaging'), ('marketing', 'messaging'),
  ('sales', 'messaging'), ('press', 'messaging'), ('media', 'messaging'),
  ('news', 'messaging'), ('announcements', 'messaging'), ('announcement', 'messaging'),
  ('updates', 'messaging'), ('alerts', 'messaging'), ('bot', 'messaging'),
  ('bots', 'messaging'), ('automated', 'messaging'),
  -- Third-party brands
  ('google', 'third_party'), ('googlesupport', 'third_party'), ('android', 'third_party'),
  ('apple', 'third_party'), ('microsoft', 'third_party'), ('supabase', 'third_party'),
  ('cloudflare', 'third_party'), ('github', 'third_party'), ('capacitor', 'third_party'),
  ('anthropic', 'third_party'), ('openai', 'third_party'), ('whatsapp', 'third_party'),
  ('telegram', 'third_party'), ('instagram', 'third_party'), ('facebook', 'third_party'),
  ('meta', 'third_party'), ('twitter', 'third_party'), ('youtube', 'third_party'),
  ('amazon', 'third_party'), ('flipkart', 'third_party'),
  -- DRAFT FOR REVIEW: offensive terms (English + romanised Hindi placeholder list)
  ('fuck', 'offensive_draft'), ('shit', 'offensive_draft'), ('bitch', 'offensive_draft'),
  ('asshole', 'offensive_draft'), ('bastard', 'offensive_draft'), ('chutiya', 'offensive_draft'),
  ('madarchod', 'offensive_draft'), ('behenchod', 'offensive_draft'), ('bhosdike', 'offensive_draft'),
  ('harami', 'offensive_draft'), ('kamina', 'offensive_draft'), ('gandu', 'offensive_draft'),
  ('randi', 'offensive_draft'), ('saala', 'offensive_draft')
) as v(name, cat)
on conflict (norm_name) do nothing;

-- ── 3. Permanent username history (blocks reuse forever, incl. after delete) ─
-- Privacy note: only the normalized handle and release timestamp are kept
-- permanently. `original_user_id` is set NULL on account deletion.
create table if not exists public.username_history (
  norm_name text primary key,
  norm_alt_i text not null,
  original_user_id uuid null references auth.users(id) on delete set null,
  released_at timestamptz not null default now()
);

create index if not exists idx_username_history_alt_i
  on public.username_history (norm_alt_i);

alter table public.username_history enable row level security;
revoke all on public.username_history from anon, authenticated;
grant select, insert, update on public.username_history to service_role;

-- Archive active username whenever a profile row is deleted (belt-and-suspenders
-- alongside delete_user_data()).
create or replace function public.archive_profile_username_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.username is not null then
    insert into public.username_history (norm_name, norm_alt_i, original_user_id, released_at)
    values (
      public.normalize_username(old.username),
      public.normalize_username_alt_i(old.username),
      old.user_id,
      now()
    )
    on conflict (norm_name) do update
      set released_at = excluded.released_at,
          original_user_id = excluded.original_user_id;
  end if;
  return old;
end;
$$;

drop trigger if exists trg_archive_profile_username_on_delete on public.profiles;
create trigger trg_archive_profile_username_on_delete
  before delete on public.profiles
  for each row
  execute function public.archive_profile_username_on_delete();

-- ── 4. Rate-limit logs & admin override audit table ─────────────────────────
create table if not exists public.username_claim_log (
  id bigserial primary key,
  caller_user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);

create index if not exists idx_username_claim_log_caller_time
  on public.username_claim_log (caller_user_id, attempted_at desc);

alter table public.username_claim_log enable row level security;
revoke all on public.username_claim_log from anon, authenticated;
grant select, insert, delete on public.username_claim_log to service_role;

create table if not exists public.username_lookup_log (
  id bigserial primary key,
  caller_user_id uuid not null references auth.users(id) on delete cascade,
  looked_up_at timestamptz not null default now()
);

create index if not exists idx_username_lookup_log_caller_time
  on public.username_lookup_log (caller_user_id, looked_up_at desc);

alter table public.username_lookup_log enable row level security;
revoke all on public.username_lookup_log from anon, authenticated;
grant select, insert, delete on public.username_lookup_log to service_role;

create table if not exists public.username_admin_audit (
  id bigserial primary key,
  actor_user_id uuid null references auth.users(id) on delete set null,
  target_user_id uuid null references auth.users(id) on delete set null,
  old_username text null,
  new_username text not null,
  reason text not null,
  created_at timestamptz not null default now()
);

alter table public.username_admin_audit enable row level security;
revoke all on public.username_admin_audit from anon, authenticated;
grant select, insert on public.username_admin_audit to service_role;

-- ── 5. sync_table_columns() — all 20 tables verbatim + username columns ─────
create or replace function public.sync_table_columns()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select '{
    "profiles": ["id","user_id","display_name","username","username_changed_at","avatar_path","avatar_updated_at","base_currency","locale","time_zone","theme","accent","default_account_id","hide_balances","week_start","month_start_day","onboarded_at","notification_prefs","created_at","updated_at","deleted_at","server_seq","version"],
    "accounts": ["id","user_id","name","kind","currency","opening_balance_minor","opening_billed_minor","opening_date","icon","color","sort_order","archived_at","exclude_from_net_worth","credit_limit_minor","statement_day","due_day","current_value_minor","valued_at","last_reconciled_at","note","created_at","updated_at","deleted_at","server_seq","version"],
    "loan_terms": ["id","user_id","account_id","direction","counterparty","principal_minor","annual_rate_bps","tenure_months","start_date","first_emi_date","emi_minor","payment_day","interest_category_id","rate_type","created_at","updated_at","deleted_at","server_seq","version"],
    "categories": ["id","user_id","name","kind","parent_id","icon","color","sort_order","archived_at","system_key","created_at","updated_at","deleted_at","server_seq","version"],
    "tags": ["id","user_id","name","color","created_at","updated_at","deleted_at","server_seq","version"],
    "categorization_rules": ["id","user_id","name","match_field","match_type","pattern","target_type","category_id","account_id","tag_ids","priority","enabled","created_at","updated_at","deleted_at","server_seq","version"],
    "people": ["id","user_id","name","phone","note","created_at","updated_at","deleted_at","server_seq","version"],
    "person_entries": ["id","user_id","person_id","direction","amount_minor","occurred_on","occurred_time","note","source","import_key","import_batch_id","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_rules": ["id","user_id","title","type","account_id","to_account_id","amount_minor","category_id","payee","note","freq","interval","by_weekday","by_month_day","start_date","end_date","max_count","mode","remind_days_before","paused_at","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_overrides": ["id","user_id","rule_id","occurrence_date","action","new_date","new_amount_minor","created_at","updated_at","deleted_at","server_seq","version"],
    "subscription_decisions": ["id","user_id","fingerprint","payee_norm","decision","last_amount_minor","currency","created_at","updated_at","deleted_at","server_seq","version"],
    "goals": ["id","user_id","name","target_minor","currency","target_date","icon","color","linked_account_id","completed_at","created_at","updated_at","deleted_at","server_seq","version"],
    "goal_contributions": ["id","user_id","goal_id","amount_minor","occurred_on","note","created_at","updated_at","deleted_at","server_seq","version"],
    "transactions": ["id","user_id","type","account_id","amount_minor","occurred_on","occurred_time","category_id","to_account_id","to_amount_minor","payee","note","payment_method","fx_rate","base_amount_minor","recurring_rule_id","recurring_occurrence_date","person_id","iou_direction","source","adjustment_sign","created_at","updated_at","deleted_at","server_seq","version"],
    "transaction_tags": ["id","user_id","transaction_id","tag_id","created_at","updated_at","deleted_at","server_seq","version"],
    "transaction_splits": ["id","user_id","transaction_id","category_id","amount_minor","note","created_at","updated_at","deleted_at","server_seq","version"],
    "attachments": ["id","user_id","transaction_id","storage_path","mime_type","size_bytes","width","height","upload_state","created_at","updated_at","deleted_at","server_seq","version"],
    "budgets": ["id","user_id","category_id","amount_minor","effective_from","rollover","alert_thresholds","created_at","updated_at","deleted_at","server_seq","version"],
    "saved_filters": ["id","user_id","name","filter","created_at","updated_at","deleted_at","server_seq","version"],
    "notifications": ["id","user_id","kind","title","body","payload","read_at","dedupe_key","created_at","updated_at","deleted_at","server_seq","version"]
  }'::jsonb
$fn$;

comment on function public.sync_table_columns() is
  'Whitelist of columns sync_push may inspect, per synced table. supabase/tests/04_sync_columns.sql verifies parity with real schema. Note: sync_push strips server-only profiles.username and profiles.username_changed_at before writing.';

revoke all on function public.sync_table_columns() from public;
grant execute on function public.sync_table_columns() to authenticated, service_role;

-- ── 6. sync_push(jsonb) — strips server-only username fields on profiles ────
create or replace function public.sync_push(changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_change jsonb;
  v_table text;
  v_row jsonb;
  v_existing jsonb;
  v_now timestamptz := now();
  v_clamp_limit timestamptz := v_now + interval '5 minutes';
  accepted jsonb := '[]'::jsonb;
  rejected jsonb := '[]'::jsonb;
  v_id uuid;
  v_id_text text;
  v_incoming_updated_at timestamptz;
  v_existing_updated_at timestamptz;
  v_existing_version int;
  v_col_list text;
  v_set_clause text;
  v_ret_server_seq bigint;
  v_ret_version int;
  v_lock_key bigint := hashtextextended('sanchay_sync_push:' || coalesce(auth.uid()::text, ''), 0);
  v_allowed_tables text[] := array[
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules', 'people', 'person_entries',
    'recurring_rules', 'recurring_overrides', 'subscription_decisions', 'goals', 'goal_contributions',
    'transactions', 'transaction_tags', 'transaction_splits', 'attachments',
    'budgets', 'saved_filters', 'notifications'
  ];
  v_table_columns jsonb := public.sync_table_columns();
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if exists (
    select 1
    from auth.users
    where id = v_user_id
      and banned_until is not null
      and banned_until > now()
  ) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  if jsonb_array_length(changes) > 100 then
    raise exception 'Too many changes (max 100 per call)' using errcode = '54000';
  end if;

  set local lock_timeout = '3000ms';
  begin
    perform pg_advisory_xact_lock(v_lock_key);
  exception when lock_not_available then
    raise exception 'sync_busy: another sync for this account is still running; retry shortly'
      using errcode = '55P03';
  end;

  set local lock_timeout = default;

  for v_change in select * from jsonb_array_elements(changes)
  loop
    v_table := v_change->>'table';
    v_row := v_change->'row';
    v_id_text := v_row->>'id';
    v_id := null;

    begin
      if v_table is null or not (v_table = any(v_allowed_tables)) then
        raise exception 'Table not allowed for sync: %', v_table;
      end if;

      if v_id_text is null then
        raise exception 'Missing id in row for table %', v_table;
      end if;

      v_id := v_id_text::uuid;

      v_incoming_updated_at := least(
        (v_row->>'updated_at')::timestamptz,
        v_clamp_limit
      );

      v_row := jsonb_set(v_row, '{updated_at}', to_jsonb(v_incoming_updated_at));

      if v_row ? 'created_at' then
        v_row := jsonb_set(v_row, '{created_at}',
          to_jsonb(least((v_row->>'created_at')::timestamptz, v_clamp_limit)));
      end if;

      v_row := jsonb_set(v_row, '{user_id}', to_jsonb(v_user_id));

      -- Username columns are strictly server-managed via RPCs.
      -- Stripping them here keeps older clients syncing cleanly and blocks
      -- clients from overwriting them via sync_push.
      if v_table = 'profiles' then
        v_row := v_row - 'username' - 'username_changed_at';
      end if;

      execute format(
        'select updated_at, version from public.%I where id = $1 and user_id = $2',
        v_table
      ) into v_existing_updated_at, v_existing_version
      using v_id, v_user_id;

      if v_existing_updated_at is null then
        if (v_row->>'deleted_at') is not null
           and (((v_row->>'server_seq') is not null) or coalesce((v_row->>'version')::int, 1) > 1) then
          accepted := accepted || jsonb_build_object(
            'table', v_table,
            'id', v_id_text,
            'server_seq', null,
            'version', coalesce((v_row->>'version')::int, 1)
          );
        else
          v_col_list := (
            select string_agg(format('%I', value), ', ')
            from jsonb_array_elements_text(v_table_columns->v_table)
            where v_row ? value
          );

          execute format(
            'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)
             returning server_seq, version',
            v_table, v_col_list, v_col_list, v_table
          ) into v_ret_server_seq, v_ret_version
          using v_row;

          accepted := accepted || jsonb_build_object(
            'table', v_table,
            'id', v_id_text,
            'server_seq', v_ret_server_seq,
            'version', v_ret_version
          );
        end if;
      else
        if v_incoming_updated_at > v_existing_updated_at
           or (v_incoming_updated_at = v_existing_updated_at
               and coalesce((v_row->>'version')::int, 0) > v_existing_version) then

          v_set_clause := (
            select string_agg(format('%I = r.%I', value, value), ', ')
            from jsonb_array_elements_text(v_table_columns->v_table)
            where value not in ('id', 'user_id', 'created_at', 'server_seq', 'version')
              and v_row ? value
          );

          execute format(
            'update public.%I as t set %s
             from jsonb_populate_record(null::public.%I, $1) as r
             where t.id = $2 and t.user_id = $3
             returning t.server_seq, t.version',
            v_table, v_set_clause, v_table
          ) into v_ret_server_seq, v_ret_version
          using v_row, v_id, v_user_id;

          accepted := accepted || jsonb_build_object(
            'table', v_table,
            'id', v_id_text,
            'server_seq', v_ret_server_seq,
            'version', v_ret_version
          );
        else
          execute format(
            'select row_to_json(t)::jsonb from public.%I t where id = $1 and user_id = $2',
            v_table
          ) into v_existing using v_id, v_user_id;

          rejected := rejected || jsonb_build_object(
            'table', v_table,
            'id', v_id_text,
            'row', v_existing,
            'server_row', v_existing
          );
        end if;
      end if;

    exception when others then
      rejected := rejected || jsonb_build_object(
        'table', v_table,
        'id', v_id_text,
        'row', v_row,
        'error', sqlerrm
      );
    end;
  end loop;

  return jsonb_build_object(
    'accepted', accepted,
    'rejected', rejected
  );
end;
$$;

-- ── 7. delete_user_data(uuid) — archive username before deleting profiles ───
create or replace function public.delete_user_data(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_active_username text;
  v_tables text[] := array[
    'support_ticket_comments',
    'support_tickets',
    'welcome_email_dispatches',
    'notifications',
    'saved_filters',
    'transaction_tags',
    'attachments',
    'goal_contributions',
    'recurring_overrides',
    'subscription_decisions',
    'budgets',
    'transaction_splits',
    'transactions',
    'loan_terms',
    'goals',
    'recurring_rules',
    'categorization_rules',
    'person_entries',
    'people',
    'tags',
    'categories',
    'accounts',
    'push_subscriptions',
    'sync_purge_state',
    'profiles'
  ];
  v_tbl text;
begin
  if p_user_id is null then
    raise exception 'p_user_id must not be null';
  end if;

  -- Explicitly archive the active handle before removing profiles so it stays
  -- permanently unavailable to other users.
  select username into v_active_username
  from public.profiles
  where user_id = p_user_id;

  if v_active_username is not null then
    insert into public.username_history (norm_name, norm_alt_i, original_user_id, released_at)
    values (
      public.normalize_username(v_active_username),
      public.normalize_username_alt_i(v_active_username),
      p_user_id,
      now()
    )
    on conflict (norm_name) do update
      set released_at = excluded.released_at,
          original_user_id = excluded.original_user_id;
  end if;

  foreach v_tbl in array v_tables loop
    if to_regclass('public.' || v_tbl) is not null then
      if v_tbl = 'support_ticket_comments' then
        delete from public.support_ticket_comments
        where author_id = p_user_id
           or ticket_id in (select id from public.support_tickets where user_id = p_user_id);
      else
        execute format('delete from public.%I where user_id = $1', v_tbl) using p_user_id;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.delete_user_data(uuid) from public;
grant execute on function public.delete_user_data(uuid) to service_role;

-- ── 8. claim_or_change_username(text) — atomic, rate-limited, returns JSONB ─
-- Business-rule denials return `{ ok: false, error: ... }` instead of raising
-- exceptions so the rate-limit row in `username_claim_log` commits every time!
create or replace function public.claim_or_change_username(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := lower(ltrim(trim(coalesce(p_username, '')), '@'));
  v_norm_l text := public.normalize_username(v_clean);
  v_norm_i text := public.normalize_username_alt_i(v_clean);
  v_recent_attempts int;
  v_current_username text;
  v_current_changed_at timestamptz;
  v_next_eligible timestamptz;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if public.is_current_user_banned() then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  -- Rate limit: 10 claim attempts per caller per rolling hour
  select count(*) into v_recent_attempts
  from public.username_claim_log
  where caller_user_id = v_uid
    and attempted_at > v_now - interval '1 hour';

  if v_recent_attempts >= 10 then
    return jsonb_build_object(
      'ok', false,
      'error', 'rate_limited'
    );
  end if;

  -- Always log the attempt BEFORE validating name availability so attackers
  -- cannot probe taken names by bypassing the counter with rolled-back errors.
  insert into public.username_claim_log (caller_user_id, attempted_at)
  values (v_uid, v_now);

  -- Format validation
  if v_clean !~ '^[a-z][a-z0-9_]{2,19}$'
     or right(v_clean, 1) = '_'
     or position('__' in v_clean) > 0 then
    return jsonb_build_object(
      'ok', false,
      'error', 'invalid_format'
    );
  end if;

  select username, username_changed_at
    into v_current_username, v_current_changed_at
  from public.profiles
  where user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'error', 'profile_not_found'
    );
  end if;

  -- Re-submitting the exact current username is a safe no-op
  if v_current_username = v_clean then
    return jsonb_build_object(
      'ok', true,
      'username', v_current_username,
      'usernameChangedAt', v_current_changed_at,
      'nextEligibleAt', case
        when v_current_changed_at is null then null
        else v_current_changed_at + interval '90 days'
      end
    );
  end if;

  -- 90-day cooldown applies after the first claim (first claim is free)
  if v_current_changed_at is not null then
    v_next_eligible := v_current_changed_at + interval '90 days';
    if v_now < v_next_eligible then
      return jsonb_build_object(
        'ok', false,
        'error', 'cooldown',
        'nextEligibleAt', v_next_eligible
      );
    end if;
  end if;

  -- Reserved exact match (1->l and 1->i) or forbidden substring
  if exists (
    select 1 from public.reserved_usernames
    where norm_name in (v_norm_l, v_norm_i)
       or norm_alt_i in (v_norm_l, v_norm_i)
  ) or (
    v_norm_l ~ '(sanchay|admin|official|support|moderator)'
    or v_norm_i ~ '(sanchay|admin|official|support|moderator)'
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'not_available'
    );
  end if;

  -- Released history check: another user can never reuse a released name
  -- (previous owner may reclaim it subject to the 90-day cooldown checked above).
  if exists (
    select 1 from public.username_history
    where (norm_name in (v_norm_l, v_norm_i) or norm_alt_i in (v_norm_l, v_norm_i))
      and original_user_id is distinct from v_uid
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'not_available'
    );
  end if;

  -- Pre-check active holders (exact DB unique indexes enforce concurrency atomically)
  if exists (
    select 1 from public.profiles
    where user_id <> v_uid
      and username is not null
      and (
        public.normalize_username(username) in (v_norm_l, v_norm_i)
        or public.normalize_username_alt_i(username) in (v_norm_l, v_norm_i)
      )
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'not_available'
    );
  end if;

  begin
    if v_current_username is not null then
      insert into public.username_history (norm_name, norm_alt_i, original_user_id, released_at)
      values (
        public.normalize_username(v_current_username),
        public.normalize_username_alt_i(v_current_username),
        v_uid,
        v_now
      )
      on conflict (norm_name) do update
        set released_at = excluded.released_at
        where public.username_history.original_user_id = v_uid;
    end if;

    perform set_config('sanchay.username_rpc', 'true', true);
    update public.profiles
    set username = v_clean,
        username_changed_at = v_now,
        updated_at = v_now
    where user_id = v_uid;
    perform set_config('sanchay.username_rpc', 'false', true);
  exception
    when unique_violation then
      perform set_config('sanchay.username_rpc', 'false', true);
      -- Concurrent race caught by idx_profiles_username_norm_l/i_unique;
      -- claim log row remains committed!
      return jsonb_build_object(
        'ok', false,
        'error', 'not_available'
      );
    when others then
      perform set_config('sanchay.username_rpc', 'false', true);
      raise;
  end;

  return jsonb_build_object(
    'ok', true,
    'username', v_clean,
    'usernameChangedAt', v_now,
    'nextEligibleAt', v_now + interval '90 days'
  );
end;
$$;

revoke all on function public.claim_or_change_username(text) from public;
grant execute on function public.claim_or_change_username(text) to authenticated;

-- ── 9. lookup_username(text) — exact match, rate-limited, zero PII/IDs ──────
-- Never returns email, user_id, or avatar_path. The `lookup-username` Edge
-- Function calls this RPC AS THE SIGNED-IN USER and mints a short-lived signed
-- URL only when `found` and `hasAvatar` are true.
create or replace function public.lookup_username(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_clean text := lower(ltrim(trim(coalesce(p_username, '')), '@'));
  v_recent_count int;
  v_now timestamptz := now();
  v_row record;
begin
  if v_caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if public.is_current_user_banned() then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  -- Rate limit: 20 lookups per caller per rolling hour
  select count(*) into v_recent_count
  from public.username_lookup_log
  where caller_user_id = v_caller
    and looked_up_at > v_now - interval '1 hour';

  if v_recent_count >= 20 then
    return jsonb_build_object(
      'ok', false,
      'error', 'rate_limited'
    );
  end if;

  insert into public.username_lookup_log (caller_user_id, looked_up_at)
  values (v_caller, v_now);

  -- Exact match only (no listing, no prefix/substring search)
  select username, display_name, (avatar_path is not null) as has_avatar, avatar_updated_at
    into v_row
  from public.profiles
  where username = v_clean
    and deleted_at is null
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok', true,
      'found', false
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'username', v_row.username,
    'displayName', v_row.display_name,
    'hasAvatar', v_row.has_avatar,
    'avatarUpdatedAt', v_row.avatar_updated_at
  );
end;
$$;

revoke all on function public.lookup_username(text) from public;
grant execute on function public.lookup_username(text) to authenticated;

-- ── 10. Audited admin override (JWT app_metadata.role = 'admin' / service) ──
create or replace function public.admin_assign_username(
  p_user_id uuid,
  p_username text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_is_admin boolean := coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
  v_is_service boolean :=
    current_setting('role', true) = 'service_role'
    or coalesce((auth.jwt() ->> 'role'), '') = 'service_role';
  v_clean text := lower(ltrim(trim(coalesce(p_username, '')), '@'));
  v_norm_l text := public.normalize_username(v_clean);
  v_norm_i text := public.normalize_username_alt_i(v_clean);
  v_old_username text;
  v_now timestamptz := now();
begin
  if not v_is_admin and not v_is_service then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Audit reason is required (min 5 chars)' using errcode = '22023';
  end if;

  if v_clean !~ '^[a-z][a-z0-9_]{2,19}$'
     or right(v_clean, 1) = '_'
     or position('__' in v_clean) > 0 then
    raise exception 'Invalid username format' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.profiles
    where user_id <> p_user_id
      and username is not null
      and (
        public.normalize_username(username) in (v_norm_l, v_norm_i)
        or public.normalize_username_alt_i(username) in (v_norm_l, v_norm_i)
      )
  ) then
    raise exception 'Username is not available' using errcode = '23505';
  end if;

  select username into v_old_username
  from public.profiles
  where user_id = p_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if v_old_username is not null and v_old_username <> v_clean then
    insert into public.username_history (norm_name, norm_alt_i, original_user_id, released_at)
    values (
      public.normalize_username(v_old_username),
      public.normalize_username_alt_i(v_old_username),
      p_user_id,
      v_now
    )
    on conflict (norm_name) do update
      set released_at = excluded.released_at;
  end if;

  perform set_config('sanchay.username_rpc', 'true', true);
  begin
    update public.profiles
    set username = v_clean,
        username_changed_at = v_now,
        updated_at = v_now
    where user_id = p_user_id;
  exception when others then
    perform set_config('sanchay.username_rpc', 'false', true);
    raise;
  end;
  perform set_config('sanchay.username_rpc', 'false', true);

  insert into public.username_admin_audit (
    actor_user_id,
    target_user_id,
    old_username,
    new_username,
    reason,
    created_at
  ) values (
    v_caller,
    p_user_id,
    v_old_username,
    v_clean,
    trim(p_reason),
    v_now
  );

  return jsonb_build_object(
    'ok', true,
    'userId', p_user_id,
    'oldUsername', v_old_username,
    'newUsername', v_clean,
    'reason', trim(p_reason)
  );
end;
$$;

revoke all on function public.admin_assign_username(uuid, text, text) from public;
grant execute on function public.admin_assign_username(uuid, text, text) to authenticated, service_role;
