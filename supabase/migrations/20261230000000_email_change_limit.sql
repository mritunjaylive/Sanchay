-- ============================================================================
-- Sanchay: Email Change 365-Day Limit & Audited Admin Override
-- Migration: 20261230000000_email_change_limit.sql
--
-- Features:
-- 1. Enforces a 1-change-per-365-days limit directly on `auth.users`:
--    - REQUEST path (`email_change` being set): refuses blocked requests BEFORE
--      confirmation emails are dispatched so users see an immediate clear error.
--    - COMPLETION / ADMIN path (`email` being updated directly): also refuses
--      blocked changes, including Supabase Dashboard / Admin API updates.
-- 2. Records ONLY completed email changes in `public.email_change_events`
--    (unconfirmed requests never count and never consume an override).
-- 3. Old-email security notice is handled by Supabase's built-in
--    "Email address changed" notification via `auth-email-hook`
--    (`email_changed_notification`), NOT a database webhook.
-- 4. Audited admin override via `admin_grant_email_change_override()` checking
--    JWT `app_metadata.role = 'admin'` (NOT non-existent `profiles.is_admin`)
--    or `service_role`.
--
-- Note — granting an override from the Supabase SQL Editor (`auth.jwt()` is empty):
--   insert into public.email_change_overrides (user_id, actor_user_id, reason, expires_at)
--   values ('<USER_UUID>', null, 'Verified manual override via SQL Editor', now() + interval '48 hours');
--
-- Rollback: supabase/migrations/rollbacks/20261230000000_email_change_limit.down.sql
-- ============================================================================

-- ── 1. Internal tables (RLS on, zero client access) ─────────────────────────
create table if not exists public.email_change_events (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  old_email text not null,
  new_email text not null,
  changed_at timestamptz not null default now(),
  overridden_by_admin boolean not null default false,
  override_reason text null
);

create index if not exists idx_email_change_events_user_changed
  on public.email_change_events (user_id, changed_at desc);

alter table public.email_change_events enable row level security;
revoke all on public.email_change_events from anon, authenticated;
grant select, insert, delete on public.email_change_events to service_role;

create table if not exists public.email_change_overrides (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid null references auth.users(id) on delete set null,
  reason text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  consumed_at timestamptz null
);

create index if not exists idx_email_change_overrides_user_active
  on public.email_change_overrides (user_id, expires_at desc)
  where consumed_at is null;

alter table public.email_change_overrides enable row level security;
revoke all on public.email_change_overrides from anon, authenticated;
grant select, insert, update, delete on public.email_change_overrides to service_role;

-- ── 2. Helper: active unexpired, unconsumed override check ──────────────────
create or replace function public.has_active_email_change_override(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.email_change_overrides
    where user_id = p_user_id
      and consumed_at is null
      and expires_at > now()
  );
$$;

revoke all on function public.has_active_email_change_override(uuid) from public;
grant execute on function public.has_active_email_change_override(uuid) to service_role;

-- ── 3. BEFORE UPDATE trigger on auth.users (request AND completion paths) ───
create or replace function public.enforce_email_change_limit()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_is_request boolean :=
    new.email_change is distinct from old.email_change
    and coalesce(trim(new.email_change), '') <> ''
    and lower(trim(new.email_change)) <> lower(trim(coalesce(old.email, '')));
  v_is_completion boolean :=
    new.email is distinct from old.email
    and coalesce(trim(old.email), '') <> ''
    and coalesce(trim(new.email), '') <> '';
  v_last_changed_at timestamptz;
  v_next_eligible_at timestamptz;
begin
  if not v_is_request and not v_is_completion then
    return new;
  end if;

  select changed_at into v_last_changed_at
  from public.email_change_events
  where user_id = new.id
  order by changed_at desc, id desc
  limit 1;

  if v_last_changed_at is null then
    return new;
  end if;

  v_next_eligible_at := v_last_changed_at + interval '365 days';
  if now() >= v_next_eligible_at then
    return new;
  end if;

  -- Active override lets both the request AND the subsequent confirmation pass.
  -- It is consumed ONLY in the AFTER UPDATE trigger when `email` actually changes.
  if public.has_active_email_change_override(new.id) then
    return new;
  end if;

  raise exception 'email_change_limit: Email address can only be changed once every 365 days. Next eligible date: %',
    to_char(v_next_eligible_at at time zone 'UTC', 'YYYY-MM-DD')
    using errcode = '23514';
end;
$$;

drop trigger if exists trg_enforce_email_change_limit on auth.users;
create trigger trg_enforce_email_change_limit
  before update on auth.users
  for each row
  execute function public.enforce_email_change_limit();

-- ── 4. AFTER UPDATE trigger on auth.users (completed changes only) ──────────
create or replace function public.record_email_change_event()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_override_id bigint;
  v_override_reason text;
begin
  if new.email is not distinct from old.email
     or coalesce(trim(old.email), '') = ''
     or coalesce(trim(new.email), '') = '' then
    return new;
  end if;

  select id, reason into v_override_id, v_override_reason
  from public.email_change_overrides
  where user_id = new.id
    and consumed_at is null
    and expires_at > now()
  order by created_at desc
  limit 1
  for update;

  if v_override_id is not null then
    update public.email_change_overrides
    set consumed_at = now()
    where id = v_override_id;
  end if;

  insert into public.email_change_events (
    user_id,
    old_email,
    new_email,
    changed_at,
    overridden_by_admin,
    override_reason
  ) values (
    new.id,
    lower(trim(old.email)),
    lower(trim(new.email)),
    now(),
    (v_override_id is not null),
    v_override_reason
  );

  return new;
end;
$$;

drop trigger if exists trg_record_email_change_event on auth.users;
create trigger trg_record_email_change_event
  after update on auth.users
  for each row
  execute function public.record_email_change_event();

-- ── 5. Self-service eligibility RPC ─────────────────────────────────────────
create or replace function public.get_email_change_eligibility()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_last_changed_at timestamptz;
  v_next_eligible_at timestamptz;
  v_has_override boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select changed_at into v_last_changed_at
  from public.email_change_events
  where user_id = v_uid
  order by changed_at desc, id desc
  limit 1;

  v_has_override := public.has_active_email_change_override(v_uid);
  v_next_eligible_at := case
    when v_last_changed_at is null then null
    else v_last_changed_at + interval '365 days'
  end;

  return jsonb_build_object(
    'eligible', (v_next_eligible_at is null or now() >= v_next_eligible_at or v_has_override),
    'lastChangedAt', v_last_changed_at,
    'nextEligibleAt', v_next_eligible_at,
    'hasOverride', v_has_override
  );
end;
$$;

revoke all on function public.get_email_change_eligibility() from public;
grant execute on function public.get_email_change_eligibility() to authenticated;

-- ── 6. Audited admin override RPC (JWT app_metadata.role='admin' / service) ─
create or replace function public.admin_grant_email_change_override(
  p_user_id uuid,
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
  v_expires_at timestamptz := now() + interval '48 hours';
  v_id bigint;
begin
  if not v_is_admin and not v_is_service then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'p_user_id must not be null' using errcode = '22023';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Audit reason is required (min 5 chars)' using errcode = '22023';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  insert into public.email_change_overrides (
    user_id,
    actor_user_id,
    reason,
    expires_at
  ) values (
    p_user_id,
    v_caller,
    trim(p_reason),
    v_expires_at
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'overrideId', v_id,
    'userId', p_user_id,
    'reason', trim(p_reason),
    'expiresAt', v_expires_at
  );
end;
$$;

revoke all on function public.admin_grant_email_change_override(uuid, text) from public;
grant execute on function public.admin_grant_email_change_override(uuid, text) to authenticated, service_role;
