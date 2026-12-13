-- ============================================================================
-- Sanchay: Migration 27 — Complete Ban Enforcement & Server-Side Admin Search
--
-- 1. Canonical public.is_current_user_banned() helper (search_path = public, auth).
-- 2. Enforce AND NOT public.is_current_user_banned() on ALL user-facing RLS
--    policies across application tables and storage.objects.
-- 3. Enforce ban rejection ('Account is suspended', SQLSTATE 42501) on remaining
--    user-facing RPCs outside sync_push/sync_pull (check_attachment_quota,
--    add_ticket_comment_atomic). Service-role ban appeals remain permitted.
-- 4. Add service_role-only public.list_admin_users() RPC with SQL search,
--    status filtering, pagination, and filtered total_count.
-- ============================================================================

-- ── 1. Canonical ban check helper ─────────────────────────────────────────────
create or replace function public.is_current_user_banned()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select coalesce(
    (
      select (banned_until is not null and banned_until > now())
      from auth.users
      where id = auth.uid()
    ),
    false
  );
$$;

revoke all on function public.is_current_user_banned() from public;
grant execute on function public.is_current_user_banned() to anon, authenticated, service_role;

-- ── 2. Enforce ban check across ALL user-owned application table RLS policies ─
do $$
declare
  v_tbl text;
  v_tables text[] := array[
    'profiles',
    'accounts',
    'loan_terms',
    'categories',
    'tags',
    'transactions',
    'transaction_tags',
    'transaction_splits',
    'attachments',
    'budgets',
    'recurring_rules',
    'recurring_overrides',
    'goals',
    'goal_contributions',
    'saved_filters',
    'notifications',
    'categorization_rules',
    'people'
  ];
begin
  foreach v_tbl in array v_tables loop
    execute format('drop policy if exists %I on public.%I', v_tbl || '_select_own', v_tbl);
    execute format(
      'create policy %I on public.%I for select using (user_id = auth.uid() and not public.is_current_user_banned())',
      v_tbl || '_select_own', v_tbl
    );

    execute format('drop policy if exists %I on public.%I', v_tbl || '_insert_own', v_tbl);
    execute format(
      'create policy %I on public.%I for insert with check (user_id = auth.uid() and not public.is_current_user_banned())',
      v_tbl || '_insert_own', v_tbl
    );

    execute format('drop policy if exists %I on public.%I', v_tbl || '_update_own', v_tbl);
    execute format(
      'create policy %I on public.%I for update using (user_id = auth.uid() and not public.is_current_user_banned()) with check (user_id = auth.uid() and not public.is_current_user_banned())',
      v_tbl || '_update_own', v_tbl
    );
  end loop;
end;
$$;

-- push_subscriptions
drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (user_id = auth.uid() and not public.is_current_user_banned());

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (user_id = auth.uid() and not public.is_current_user_banned());

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (user_id = auth.uid() and not public.is_current_user_banned());

-- fx_rates
drop policy if exists "fx_rates_select_authenticated" on public.fx_rates;
create policy "fx_rates_select_authenticated" on public.fx_rates
  for select using (auth.uid() is not null and not public.is_current_user_banned());

-- sync_purge_state
drop policy if exists "Users can read own sync_purge_state" on public.sync_purge_state;
create policy "Users can read own sync_purge_state" on public.sync_purge_state
  for select using (auth.uid() = user_id and not public.is_current_user_banned());

-- support_tickets (service_role ban-appeal insertion bypasses RLS intentionally)
drop policy if exists "Users can view own tickets" on public.support_tickets;
create policy "Users can view own tickets" on public.support_tickets
  for select using (auth.uid() = user_id and not public.is_current_user_banned());

drop policy if exists "Users can create own help tickets" on public.support_tickets;
create policy "Users can create own help tickets" on public.support_tickets
  for insert with check (
    auth.uid() = user_id
    and type = 'help'
    and status = 'open'
    and admin_reply is null
    and closed_at is null
    and not public.is_current_user_banned()
  );

drop policy if exists "Users can update own ticket status" on public.support_tickets;
create policy "Users can update own ticket status" on public.support_tickets
  for update
  using (auth.uid() = user_id and not public.is_current_user_banned())
  with check (
    auth.uid() = user_id
    and status in ('open', 'closed')
    and not public.is_current_user_banned()
  );

drop policy if exists "Admins can view all tickets" on public.support_tickets;
create policy "Admins can view all tickets" on public.support_tickets
  for select using (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and not public.is_current_user_banned()
  );

drop policy if exists "Admins can update all tickets" on public.support_tickets;
create policy "Admins can update all tickets" on public.support_tickets
  for update using (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and not public.is_current_user_banned()
  );

-- support_ticket_comments
drop policy if exists "Users can view comments on own tickets" on public.support_ticket_comments;
create policy "Users can view comments on own tickets" on public.support_ticket_comments
  for select using (
    not public.is_current_user_banned()
    and exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id and t.user_id = auth.uid()
    )
  );

drop policy if exists "Users can comment on own non-closed tickets" on public.support_ticket_comments;
create policy "Users can comment on own non-closed tickets" on public.support_ticket_comments
  for insert with check (
    not public.is_current_user_banned()
    and author_role = 'user'
    and author_id = auth.uid()
    and exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id and t.user_id = auth.uid() and t.status <> 'closed'
    )
  );

drop policy if exists "Admins can view all ticket comments" on public.support_ticket_comments;
create policy "Admins can view all ticket comments" on public.support_ticket_comments
  for select using (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and not public.is_current_user_banned()
  );

drop policy if exists "Admins can insert ticket comments" on public.support_ticket_comments;
create policy "Admins can insert ticket comments" on public.support_ticket_comments
  for insert with check (
    author_role = 'admin'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and not public.is_current_user_banned()
  );

-- admin_audit_logs
drop policy if exists "Admins can view audit logs" on public.admin_audit_logs;
create policy "Admins can view audit logs" on public.admin_audit_logs
  for select using (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and not public.is_current_user_banned()
  );

-- ── 3. Enforce ban check on storage.objects (receipts bucket) ─────────────────
drop policy if exists "receipts_insert_own" on storage.objects;
create policy "receipts_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_current_user_banned()
  );

drop policy if exists "receipts_select_own" on storage.objects;
create policy "receipts_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_current_user_banned()
  );

drop policy if exists "receipts_update_own" on storage.objects;
create policy "receipts_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_current_user_banned()
  )
  with check (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_current_user_banned()
  );

drop policy if exists "receipts_delete_own" on storage.objects;
create policy "receipts_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_current_user_banned()
  );

-- ── 4. Enforce ban rejection on remaining user-facing RPCs ────────────────────
create or replace function public.check_attachment_quota(size_bytes bigint)
returns boolean
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_total bigint;
  c_max_bytes constant bigint := 104857600; -- 100 MB in bytes
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if public.is_current_user_banned() then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  if size_bytes < 0 then
    raise exception 'Invalid size_bytes: %', size_bytes;
  end if;

  select coalesce(sum(a.size_bytes), 0)
    into v_current_total
    from public.attachments a
   where a.user_id = v_user_id
     and a.deleted_at is null;

  return (v_current_total + size_bytes) <= c_max_bytes;
end;
$$;

revoke execute on function public.check_attachment_quota(bigint) from public, anon;
grant execute on function public.check_attachment_quota(bigint) to authenticated;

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
  v_effective_next_status text;
  v_now timestamptz := now();
  v_comment public.support_ticket_comments%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if public.is_current_user_banned() then
    raise exception 'Account is suspended' using errcode = '42501';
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

  if v_author_role = 'user' and v_ticket.status = 'resolved' then
    v_effective_next_status := 'open';
  else
    v_effective_next_status := p_next_status;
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

  if v_author_role = 'admin' or v_effective_next_status is not null then
    update public.support_tickets
    set
      admin_reply = case when v_author_role = 'admin' then v_trimmed_body else admin_reply end,
      status = coalesce(v_effective_next_status, status),
      closed_at = case
        when v_effective_next_status = 'closed' then v_now
        when v_effective_next_status is not null then null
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
          'next_status', v_effective_next_status
        )
      );
    end if;
  end if;

  return v_comment;
end;
$$;

revoke all on function public.add_ticket_comment_atomic(uuid, text, text) from public;
grant execute on function public.add_ticket_comment_atomic(uuid, text, text) to authenticated;

-- ── 5. Server-side admin user search, filter & pagination RPC ─────────────────
create or replace function public.list_admin_users(
  p_search text default null,
  p_filter text default 'all',
  p_page int default 1,
  p_page_size int default 50
)
returns table (
  id uuid,
  email text,
  full_name text,
  role text,
  email_confirmed_at timestamptz,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  is_banned boolean,
  total_count bigint
)
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  with params as (
    select
      nullif(trim(coalesce(p_search, '')), '') as q,
      case
        when p_filter in ('all', 'verified', 'unverified', 'banned', 'admin') then p_filter
        else 'all'
      end as flt,
      greatest(1, coalesce(p_page, 1)) as page_num,
      least(100, greatest(1, coalesce(p_page_size, 50))) as page_sz,
      now() as now_ts
  ),
  escaped as (
    select
      *,
      '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%' as like_pattern
    from params
  ),
  filtered as (
    select
      u.id,
      coalesce(u.email, '')::text as email,
      coalesce(
        nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
        nullif(trim(coalesce(u.raw_user_meta_data ->> 'name', '')), ''),
        nullif(trim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''),
        ''
      )::text as full_name,
      coalesce(nullif(u.raw_app_meta_data ->> 'role', ''), 'user')::text as role,
      u.email_confirmed_at,
      u.created_at,
      u.last_sign_in_at,
      case
        when u.banned_until is not null and u.banned_until > e.now_ts then u.banned_until
        else null
      end as banned_until,
      (u.banned_until is not null and u.banned_until > e.now_ts) as is_banned
    from auth.users u
    cross join escaped e
    where (
      e.q is null
      or coalesce(u.email, '') ilike e.like_pattern escape '\'
      or coalesce(u.raw_user_meta_data ->> 'full_name', '') ilike e.like_pattern escape '\'
      or coalesce(u.raw_user_meta_data ->> 'name', '') ilike e.like_pattern escape '\'
      or coalesce(u.raw_user_meta_data ->> 'display_name', '') ilike e.like_pattern escape '\'
    )
    and (
      e.flt = 'all'
      or (e.flt = 'verified' and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= e.now_ts))
      or (e.flt = 'unverified' and u.email_confirmed_at is null and (u.banned_until is null or u.banned_until <= e.now_ts))
      or (e.flt = 'banned' and u.banned_until is not null and u.banned_until > e.now_ts)
      or (e.flt = 'admin' and (u.raw_app_meta_data ->> 'role') = 'admin')
    )
  )
  select
    f.id,
    f.email,
    f.full_name,
    f.role,
    f.email_confirmed_at,
    f.created_at,
    f.last_sign_in_at,
    f.banned_until,
    f.is_banned,
    count(*) over() as total_count
  from filtered f
  order by f.created_at desc, f.id desc
  limit (select page_sz from params)
  offset ((select page_num from params) - 1) * (select page_sz from params);
$$;

revoke all on function public.list_admin_users(text, text, int, int) from public, anon, authenticated;
grant execute on function public.list_admin_users(text, text, int, int) to service_role;
