-- ============================================================================
-- Sanchay: Migration 25 — Data Integrity, FK Restoration & Admin/Support Hardening
--
-- 1. Idempotently clean any legacy self-transfers in transactions & recurring_rules,
--    add/validate transfer_shape safely using NOT VALID -> VALIDATE.
-- 2. Restore internal table FKs changed by Migration 24 back to their original
--    pre-Migration-24 behavior (keeping ON DELETE CASCADE strictly on user_id FKs)
--    so purge_tombstones never silently cascade-deletes live transactions/transfers.
-- 3. Tighten support_tickets & support_ticket_comments RLS, length caps, and
--    per-user rate limits; add atomic add_ticket_comment_atomic RPC.
-- 4. Add service-role indexed submit_ban_appeal_by_email RPC + rate limits.
-- 5. Add admin_audit_logs, revoke_user_sessions RPC, and atomic welcome email locks.
-- ============================================================================

-- ── 1. Soft-delete legacy self-transfers & enforce transfer invariants safely ─
update public.transactions
set
  deleted_at = coalesce(deleted_at, now()),
  updated_at = now(),
  version = version + 1
where type = 'transfer'
  and deleted_at is null
  and (to_account_id is null or to_amount_minor is null or to_account_id = account_id);

alter table public.transactions drop constraint if exists transfer_shape;
alter table public.transactions add constraint transfer_shape check (
  deleted_at is not null
  or (
    (type = 'transfer') = (to_account_id is not null and to_amount_minor is not null)
    and (type <> 'transfer' or to_account_id <> account_id)
  )
) not valid;
alter table public.transactions validate constraint transfer_shape;

update public.recurring_rules
set
  deleted_at = coalesce(deleted_at, now()),
  updated_at = now(),
  version = version + 1
where type = 'transfer'
  and deleted_at is null
  and (to_account_id is null or to_account_id = account_id);

alter table public.recurring_rules drop constraint if exists recurring_rules_transfer_shape;
alter table public.recurring_rules add constraint recurring_rules_transfer_shape check (
  deleted_at is not null
  or type <> 'transfer'
  or (to_account_id is not null and to_account_id <> account_id)
) not valid;
alter table public.recurring_rules validate constraint recurring_rules_transfer_shape;

-- ── 2. Restore internal FKs to pre-Migration-24 behavior (keep user_id CASCADE) ─
do $$
declare
  v_fk record;
  v_spec record;
  v_del_clause text;
  v_already_ok boolean;
begin
  for v_spec in
    select * from (values
      -- Internal FKs restored to pre-Migration-24 actions:
      -- 'a' = NO ACTION, 'n' = ON DELETE SET NULL, 'c' = ON DELETE CASCADE
      ('categories',           'parent_id',            'public', 'categories',      'id', 'a'),
      ('loan_terms',           'account_id',           'public', 'accounts',        'id', 'a'),
      ('loan_terms',           'interest_category_id', 'public', 'categories',      'id', 'a'),
      ('transactions',         'account_id',           'public', 'accounts',        'id', 'a'),
      ('transactions',         'to_account_id',        'public', 'accounts',        'id', 'a'),
      ('transactions',         'category_id',          'public', 'categories',      'id', 'a'),
      ('transaction_tags',     'transaction_id',       'public', 'transactions',    'id', 'a'),
      ('transaction_tags',     'tag_id',               'public', 'tags',            'id', 'a'),
      ('transaction_splits',   'transaction_id',       'public', 'transactions',    'id', 'c'),
      ('transaction_splits',   'category_id',          'public', 'categories',      'id', 'n'),
      ('attachments',          'transaction_id',       'public', 'transactions',    'id', 'a'),
      ('budgets',              'category_id',          'public', 'categories',      'id', 'a'),
      ('recurring_rules',      'account_id',           'public', 'accounts',        'id', 'a'),
      ('recurring_rules',      'to_account_id',        'public', 'accounts',        'id', 'a'),
      ('recurring_rules',      'category_id',          'public', 'categories',      'id', 'a'),
      ('recurring_overrides',  'rule_id',              'public', 'recurring_rules', 'id', 'a'),
      ('goals',                'linked_account_id',    'public', 'accounts',        'id', 'a'),
      ('goal_contributions',   'goal_id',              'public', 'goals',           'id', 'a'),
      ('categorization_rules', 'category_id',          'public', 'categories',      'id', 'n'),
      ('categorization_rules', 'account_id',           'public', 'accounts',        'id', 'n'),
      ('transactions',         'person_id',            'public', 'people',          'id', 'n')
    ) as t(tbl, col, ref_schema, ref_tbl, ref_col, act)
  loop
    if to_regclass('public.' || v_spec.tbl) is null then
      continue;
    end if;

    v_del_clause := case v_spec.act
      when 'c' then 'on delete cascade'
      when 'n' then 'on delete set null'
      else ''
    end;
    v_already_ok := false;

    for v_fk in
      select c.conname, c.confdeltype::text as del_type
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_namespace ns on ns.oid = cl.relnamespace
      join pg_attribute a on a.attrelid = cl.oid and a.attnum = c.conkey[1]
      where ns.nspname = 'public'
        and cl.relname = v_spec.tbl
        and c.contype = 'f'
        and array_length(c.conkey, 1) = 1
        and a.attname = v_spec.col
    loop
      if v_fk.del_type = v_spec.act and not v_already_ok then
        v_already_ok := true;
      else
        execute format('alter table public.%I drop constraint if exists %I', v_spec.tbl, v_fk.conname);
      end if;
    end loop;

    if not v_already_ok then
      execute format(
        'alter table public.%I add constraint %I foreign key (%I) references %I.%I(%I) %s',
        v_spec.tbl,
        v_spec.tbl || '_' || v_spec.col || '_fkey',
        v_spec.col,
        v_spec.ref_schema,
        v_spec.ref_tbl,
        v_spec.ref_col,
        v_del_clause
      );
    end if;
  end loop;
end;
$$;

-- ── 3. Support tickets constraints, strict RLS & rate limiting ───────────────
update public.support_tickets
set
  subject = left(coalesce(nullif(trim(subject), ''), 'Support Request'), 200),
  message = left(coalesce(nullif(trim(message), ''), '(empty)'), 4000),
  admin_reply = case when admin_reply is not null then left(admin_reply, 4000) else null end
where char_length(trim(subject)) not between 1 and 200
   or char_length(trim(message)) not between 1 and 4000
   or (admin_reply is not null and char_length(admin_reply) > 4000);

alter table public.support_tickets
  drop constraint if exists support_tickets_subject_len,
  drop constraint if exists support_tickets_message_len,
  drop constraint if exists support_tickets_admin_reply_len;

alter table public.support_tickets
  add constraint support_tickets_subject_len check (char_length(trim(subject)) between 1 and 200),
  add constraint support_tickets_message_len check (char_length(trim(message)) between 1 and 4000),
  add constraint support_tickets_admin_reply_len check (admin_reply is null or char_length(admin_reply) <= 4000);

update public.support_ticket_comments
set body = left(trim(body), 4000)
where char_length(trim(body)) > 4000;

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_body_len;

alter table public.support_ticket_comments
  add constraint support_ticket_comments_body_len check (char_length(trim(body)) between 1 and 4000);

-- Strict insert policy: client cannot forge status='resolved', admin_reply, closed_at, or type
drop policy if exists "Users can create own help tickets" on public.support_tickets;
create policy "Users can create own help tickets"
  on public.support_tickets
  for insert
  with check (
    auth.uid() = user_id
    and type = 'help'
    and status = 'open'
    and admin_reply is null
    and closed_at is null
  );

-- Anti-forgery & per-user rate-limit trigger on support_tickets INSERT
create or replace function public.guard_support_ticket_insert()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_role text := coalesce(current_setting('role', true), '');
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_is_admin boolean := coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
  v_account_email text;
  v_recent_count int;
begin
  -- Allow server/service_role (e.g. submit-ban-appeal) cleanly
  if v_role = 'service_role' or v_jwt_role = 'service_role' then
    new.email := lower(trim(new.email));
    new.subject := trim(new.subject);
    new.message := trim(new.message);
    return new;
  end if;

  if not v_is_admin then
    if new.type <> 'help'
       or new.status <> 'open'
       or new.admin_reply is not null
       or new.closed_at is not null then
      raise exception 'Forbidden ticket field values on create';
    end if;

    select lower(email) into v_account_email
    from auth.users
    where id = auth.uid();

    if v_account_email is null or lower(trim(new.email)) <> v_account_email then
      raise exception 'Ticket email must match the authenticated user';
    end if;
    new.email := v_account_email;
  else
    new.email := lower(trim(new.email));
  end if;

  -- Per-user hourly flood limit (max 5 tickets/hour)
  select count(*) into v_recent_count
  from public.support_tickets
  where user_id = new.user_id
    and created_at > now() - interval '1 hour';

  if v_recent_count >= 5 then
    raise exception 'Rate limit exceeded: please wait before submitting another support ticket'
      using errcode = '42901';
  end if;

  new.subject := trim(new.subject);
  new.message := trim(new.message);
  return new;
end;
$$;

drop trigger if exists trg_guard_support_ticket_insert on public.support_tickets;
create trigger trg_guard_support_ticket_insert
  before insert on public.support_tickets
  for each row execute function public.guard_support_ticket_insert();

-- Rate-limit trigger on support_ticket_comments INSERT (max 20 comments/hour per user)
create or replace function public.guard_support_ticket_comment_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(current_setting('role', true), '');
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_is_admin boolean := coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
  v_recent_count int;
begin
  new.body := trim(new.body);

  if v_role = 'service_role' or v_jwt_role = 'service_role' or v_is_admin then
    return new;
  end if;

  select count(*) into v_recent_count
  from public.support_ticket_comments
  where author_id = new.author_id
    and created_at > now() - interval '1 hour';

  if v_recent_count >= 20 then
    raise exception 'Rate limit exceeded: too many comments posted recently'
      using errcode = '42901';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_support_ticket_comment_insert on public.support_ticket_comments;
create trigger trg_guard_support_ticket_comment_insert
  before insert on public.support_ticket_comments
  for each row execute function public.guard_support_ticket_comment_insert();

-- ── 4. Admin audit logs table ─────────────────────────────────────────────────
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text not null default '',
  action text not null check (length(action) between 1 and 80),
  target_user_id uuid,
  target_email text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created
  on public.admin_audit_logs (created_at desc);

alter table public.admin_audit_logs enable row level security;

drop policy if exists "Admins can view audit logs" on public.admin_audit_logs;
create policy "Admins can view audit logs"
  on public.admin_audit_logs
  for select
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- ── 5. Atomic comment + ticket status RPC ────────────────────────────────────
create or replace function public.add_ticket_comment_atomic(
  p_ticket_id uuid,
  p_body text,
  p_next_status text default null
)
returns public.support_ticket_comments
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
  v_ticket public.support_tickets%rowtype;
  v_author_role text;
  v_author_email text;
  v_trimmed_body text := trim(coalesce(p_body, ''));
  v_now timestamptz := now();
  v_comment public.support_ticket_comments%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if char_length(v_trimmed_body) not between 1 and 4000 then
    raise exception 'Comment must be between 1 and 4000 characters';
  end if;

  select * into v_ticket
  from public.support_tickets
  where id = p_ticket_id
  for update;

  if not found then
    raise exception 'Ticket not found';
  end if;

  if v_is_admin then
    v_author_role := 'admin';
  elsif v_ticket.user_id = v_uid then
    v_author_role := 'user';
    if v_ticket.status = 'closed' then
      raise exception 'Cannot comment on a closed ticket';
    end if;
    if p_next_status is not null and p_next_status not in ('open', 'closed') then
      raise exception 'Requesters may only set status to open or closed';
    end if;
  else
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_next_status is not null and p_next_status not in ('open', 'resolved', 'closed') then
    raise exception 'Invalid ticket status';
  end if;

  select coalesce(email, '') into v_author_email
  from auth.users
  where id = v_uid;

  insert into public.support_ticket_comments (
    ticket_id,
    author_id,
    author_role,
    author_email,
    body,
    created_at
  )
  values (
    p_ticket_id,
    v_uid,
    v_author_role,
    coalesce(v_author_email, ''),
    v_trimmed_body,
    v_now
  )
  returning * into v_comment;

  if v_author_role = 'admin' or p_next_status is not null then
    update public.support_tickets
    set
      admin_reply = case when v_author_role = 'admin' then v_trimmed_body else admin_reply end,
      status = coalesce(p_next_status, status),
      closed_at = case
        when p_next_status = 'closed' then v_now
        when p_next_status is not null then null
        else closed_at
      end,
      updated_at = v_now
    where id = p_ticket_id;

    if v_author_role = 'admin' then
      insert into public.admin_audit_logs (
        actor_id,
        actor_email,
        action,
        target_user_id,
        target_email,
        details
      )
      values (
        v_uid,
        coalesce(v_author_email, ''),
        'ticket_comment',
        v_ticket.user_id,
        v_ticket.email,
        jsonb_build_object(
          'ticket_id', p_ticket_id,
          'next_status', p_next_status
        )
      );
    end if;
  end if;

  return v_comment;
end;
$$;

revoke all on function public.add_ticket_comment_atomic(uuid, text, text) from public;
grant execute on function public.add_ticket_comment_atomic(uuid, text, text) to authenticated;

-- ── 6. Indexed Ban Appeal lookup, dedupe & rate limiting (service_role only) ─
create table if not exists public.ban_appeal_rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  attempt_count int not null default 1
);

alter table public.ban_appeal_rate_limits enable row level security;

create or replace function public.submit_ban_appeal_by_email(
  p_email text,
  p_message text,
  p_client_ip text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_msg text := trim(coalesce(p_message, ''));
  v_ip text := trim(coalesce(p_client_ip, 'unknown'));
  v_ip_key text := 'ip:' || v_ip;
  v_email_key text := 'email:' || v_email;
  v_now timestamptz := now();
  v_ip_count int;
  v_email_count int;
  v_user_id uuid;
  v_banned_until timestamptz;
  v_recent_open_exists boolean;
begin
  if v_email = '' or char_length(v_email) > 320 then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_input');
  end if;
  if v_msg = '' or char_length(v_msg) > 2000 then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_input');
  end if;

  -- IP rate limit: max 8 attempts per 15 minutes
  insert into public.ban_appeal_rate_limits (key, window_start, attempt_count)
  values (v_ip_key, v_now, 1)
  on conflict (key) do update set
    attempt_count = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '15 minutes' then 1
      else public.ban_appeal_rate_limits.attempt_count + 1
    end,
    window_start = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '15 minutes' then v_now
      else public.ban_appeal_rate_limits.window_start
    end
  returning attempt_count into v_ip_count;

  if v_ip_count > 8 then
    return jsonb_build_object('accepted', false, 'rate_limited', true);
  end if;

  -- Email rate limit: max 3 attempts per 24 hours (returns silent accepted to prevent enumeration)
  insert into public.ban_appeal_rate_limits (key, window_start, attempt_count)
  values (v_email_key, v_now, 1)
  on conflict (key) do update set
    attempt_count = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '24 hours' then 1
      else public.ban_appeal_rate_limits.attempt_count + 1
    end,
    window_start = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '24 hours' then v_now
      else public.ban_appeal_rate_limits.window_start
    end
  returning attempt_count into v_email_count;

  if v_email_count > 3 then
    return jsonb_build_object('accepted', true, 'deduped', true);
  end if;

  -- Direct indexed lookup in auth.users (never scans via listUsers)
  select id, banned_until
    into v_user_id, v_banned_until
  from auth.users
  where lower(email) = v_email
  limit 1;

  if v_user_id is null or v_banned_until is null or v_banned_until <= v_now then
    -- Return generic success without leaking existence or ban state
    return jsonb_build_object('accepted', true);
  end if;

  select exists(
    select 1
    from public.support_tickets
    where user_id = v_user_id
      and type = 'ban_appeal'
      and status = 'open'
      and created_at > v_now - interval '24 hours'
  ) into v_recent_open_exists;

  if not v_recent_open_exists then
    insert into public.support_tickets (
      user_id,
      email,
      type,
      subject,
      message,
      status
    )
    values (
      v_user_id,
      v_email,
      'ban_appeal',
      'Account Ban Appeal',
      v_msg,
      'open'
    );
  end if;

  return jsonb_build_object('accepted', true);
end;
$$;

revoke all on function public.submit_ban_appeal_by_email(text, text, text) from public;
grant execute on function public.submit_ban_appeal_by_email(text, text, text) to service_role;

-- ── 7. Global session revocation helper (called on admin ban) ────────────────
create or replace function public.revoke_user_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if p_user_id is null then
    return;
  end if;

  delete from auth.refresh_tokens where user_id = p_user_id::text;
  delete from auth.sessions where user_id = p_user_id;
end;
$$;

revoke all on function public.revoke_user_sessions(uuid) from public;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

-- ── 8. Atomic welcome-email dispatch lock (no TOCTOU / metadata overwrites) ──
create table if not exists public.welcome_email_dispatches (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null check (status in ('sending', 'sent')),
  created_at timestamptz not null default now()
);

alter table public.welcome_email_dispatches enable row level security;

create or replace function public.claim_welcome_email_dispatch(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_claimed uuid;
begin
  if p_user_id is null then
    return false;
  end if;

  insert into public.welcome_email_dispatches (user_id, status)
  values (p_user_id, 'sending')
  on conflict (user_id) do nothing
  returning user_id into v_claimed;

  return v_claimed is not null;
end;
$$;

revoke all on function public.claim_welcome_email_dispatch(uuid) from public;
grant execute on function public.claim_welcome_email_dispatch(uuid) to service_role;

-- ── 9. Extend delete_user_data to clean support & welcome tables too ─────────
create or replace function public.delete_user_data(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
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
    'budgets',
    'transaction_splits',
    'transactions',
    'loan_terms',
    'goals',
    'recurring_rules',
    'categorization_rules',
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
