-- ============================================================================
-- Sanchay: Migration 26 — Remaining Security, Sync & Scalability Hardening
--
-- 1. Ensure invalid self-transfers are soft-deleted (never converted to expense).
-- 2. Block banned users immediately inside sync_push and sync_pull.
-- 3. Bound ban_appeal_rate_limits via created_at index + purge_tombstones() +
--    opportunistic cleanup in submit_ban_appeal_by_email().
-- 4. Respect legacy welcome_email_sent_at & reclaim failed/stale welcome claims.
-- 5. Automatically reopen resolved tickets when a user posts a reply/comment.
-- 6. Add get_admin_user_stats() RPC so admin-users avoids 100k full scans.
-- ============================================================================

-- ── 1. Soft-delete invalid transfers & preserve tombstone-safe constraints ───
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

-- ── 2. Immediate ban enforcement inside sync_push & sync_pull ────────────────
create or replace function public.is_current_user_banned()
returns boolean
language sql
stable
security definer
set search_path = auth, pg_temp
as $$
  select exists (
    select 1
    from auth.users
    where id = auth.uid()
      and banned_until is not null
      and banned_until > now()
  );
$$;

revoke all on function public.is_current_user_banned() from public;
grant execute on function public.is_current_user_banned() to authenticated, service_role;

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
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules', 'people',
    'recurring_rules', 'recurring_overrides', 'goals', 'goal_contributions',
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

      execute format(
        'select updated_at, version from public.%I where id = $1 and user_id = $2',
        v_table
      ) into v_existing_updated_at, v_existing_version
      using v_id, v_user_id;

      if v_existing_updated_at is null then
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

create or replace function public.sync_pull(
  p_cursor bigint,
  p_tables text[],
  p_page_size int default 500,
  p_apply_overlap boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_overlap_window bigint := 1000;
  v_query_cursor bigint := case when p_apply_overlap then greatest(0, p_cursor - v_overlap_window) else p_cursor end;
  v_actual_limit int := case when p_apply_overlap then p_page_size + v_overlap_window::int else p_page_size end;
  v_purged_seq bigint;
  v_allowed_tables text[] := array[
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules', 'people',
    'recurring_rules', 'recurring_overrides', 'goals', 'goal_contributions',
    'transactions', 'transaction_tags', 'transaction_splits', 'attachments',
    'budgets', 'saved_filters', 'notifications'
  ];
  v_table text;
  v_union_parts text[] := array[]::text[];
  v_full_query text;
  v_rows jsonb := '[]'::jsonb;
  v_next_cursor bigint := p_cursor;
  v_has_more boolean := false;
  v_count int := 0;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if public.is_current_user_banned() then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  if p_tables is null or array_length(p_tables, 1) = 0 then
    raise exception 'No tables specified for sync_pull';
  end if;

  foreach v_table in array p_tables loop
    if not (v_table = any(v_allowed_tables)) then
      raise exception 'Table not allowed for sync: %', v_table;
    end if;
  end loop;

  select purged_through_seq into v_purged_seq
  from public.sync_purge_state
  where user_id = v_user_id;

  if p_cursor > 0 and v_purged_seq is not null and p_cursor < v_purged_seq then
    return jsonb_build_object(
      'reset_required', true,
      'rows', '[]'::jsonb,
      'next_cursor', p_cursor,
      'has_more', false
    );
  end if;

  foreach v_table in array p_tables loop
    v_union_parts := v_union_parts || format(
      'select %L as tbl, server_seq, row_to_json(t)::jsonb as r from public.%I t where user_id = $1 and server_seq > $2',
      v_table, v_table
    );
  end loop;

  v_full_query := format(
    'select coalesce(jsonb_agg(r order by server_seq asc), ''[]''::jsonb),
            coalesce(max(server_seq), $3),
            count(*)
     from (
       %s
       order by server_seq asc
       limit $4
     ) sub',
    array_to_string(v_union_parts, ' union all ')
  );

  execute v_full_query
  into v_rows, v_next_cursor, v_count
  using v_user_id, v_query_cursor, p_cursor, v_actual_limit;

  v_has_more := (v_count = v_actual_limit);
  v_next_cursor := greatest(v_next_cursor, p_cursor);

  if not v_has_more and v_purged_seq is not null then
    v_next_cursor := greatest(v_next_cursor, v_purged_seq);
  end if;

  if v_has_more and v_next_cursor <= p_cursor then
    raise exception 'sync_pull aborted: has_more is true but cursor did not advance (cursor: %, next_cursor: %)', p_cursor, v_next_cursor;
  end if;

  return jsonb_build_object(
    'rows', coalesce(v_rows, '[]'::jsonb),
    'next_cursor', v_next_cursor,
    'has_more', v_has_more
  );
end;
$$;

-- ── 3. Bound ban_appeal_rate_limits + opportunistic & nightly purge ───────────
alter table public.ban_appeal_rate_limits
  add column if not exists created_at timestamptz not null default now();

create index if not exists idx_ban_appeal_rate_limits_created_at
  on public.ban_appeal_rate_limits (created_at);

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
  -- Opportunistic bounded purge (keeps table small even without pg_cron)
  delete from public.ban_appeal_rate_limits
  where created_at < v_now - interval '24 hours';

  if v_email = '' or char_length(v_email) > 320 then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_input');
  end if;
  if v_msg = '' or char_length(v_msg) > 2000 then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_input');
  end if;

  -- IP rate limit: max 8 attempts per 15 minutes
  insert into public.ban_appeal_rate_limits (key, window_start, created_at, attempt_count)
  values (v_ip_key, v_now, v_now, 1)
  on conflict (key) do update set
    attempt_count = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '15 minutes' then 1
      else public.ban_appeal_rate_limits.attempt_count + 1
    end,
    window_start = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '15 minutes' then v_now
      else public.ban_appeal_rate_limits.window_start
    end,
    created_at = v_now
  returning attempt_count into v_ip_count;

  if v_ip_count > 8 then
    return jsonb_build_object('accepted', false, 'rate_limited', true);
  end if;

  -- Email rate limit: max 3 attempts per 24 hours
  insert into public.ban_appeal_rate_limits (key, window_start, created_at, attempt_count)
  values (v_email_key, v_now, v_now, 1)
  on conflict (key) do update set
    attempt_count = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '24 hours' then 1
      else public.ban_appeal_rate_limits.attempt_count + 1
    end,
    window_start = case
      when public.ban_appeal_rate_limits.window_start < v_now - interval '24 hours' then v_now
      else public.ban_appeal_rate_limits.window_start
    end,
    created_at = v_now
  returning attempt_count into v_email_count;

  if v_email_count > 3 then
    return jsonb_build_object('accepted', true, 'deduped', true);
  end if;

  select id, banned_until
    into v_user_id, v_banned_until
  from auth.users
  where lower(email) = v_email
  limit 1;

  if v_user_id is null or v_banned_until is null or v_banned_until <= v_now then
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

create or replace function public.purge_tombstones()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cutoff timestamptz := now() - interval '90 days';
  v_tbl text;
  v_synced_tables text[] := array[
    'transaction_tags', 'transaction_splits', 'attachments', 'goal_contributions', 'recurring_overrides',
    'notifications', 'saved_filters', 'budgets', 'transactions', 'loan_terms',
    'goals', 'recurring_rules', 'categorization_rules', 'people', 'tags', 'categories', 'accounts', 'profiles'
  ];
  v_union_queries text[] := array[]::text[];
  v_candidate_users uuid[] := array[]::uuid[];
  v_uid uuid;
  v_max_purged_seq bigint;
  v_seq bigint;
  v_row_id uuid;
begin
  delete from public.ban_appeal_rate_limits
  where created_at < now() - interval '24 hours';

  foreach v_tbl in array v_synced_tables loop
    v_union_queries := v_union_queries || format(
      'select user_id from public.%I where deleted_at is not null and deleted_at < $1',
      v_tbl
    );
  end loop;

  execute format(
    'select coalesce(array_agg(distinct user_id), array[]::uuid[]) from (%s) t',
    array_to_string(v_union_queries, ' union ')
  ) into v_candidate_users using v_cutoff;

  foreach v_uid in array v_candidate_users loop
    begin
      v_max_purged_seq := 0;

      foreach v_tbl in array v_synced_tables loop
        begin
          execute format(
            'with d as (
               delete from public.%I
               where user_id = $1 and deleted_at is not null and deleted_at < $2
               returning server_seq
             ) select coalesce(max(server_seq), 0) from d',
            v_tbl
          ) into v_seq using v_uid, v_cutoff;

          if v_seq > v_max_purged_seq then
            v_max_purged_seq := v_seq;
          end if;
        exception when foreign_key_violation then
          for v_row_id in
            execute format(
              'select id from public.%I where user_id = $1 and deleted_at is not null and deleted_at < $2',
              v_tbl
            ) using v_uid, v_cutoff
          loop
            begin
              execute format(
                'delete from public.%I where id = $1 returning server_seq',
                v_tbl
              ) into v_seq using v_row_id;

              if v_seq is not null and v_seq > v_max_purged_seq then
                v_max_purged_seq := v_seq;
              end if;
            exception when foreign_key_violation then
              null;
            end;
          end loop;
        end;
      end loop;

      if v_max_purged_seq > 0 then
        insert into public.sync_purge_state (user_id, purged_through_seq, updated_at)
        values (v_uid, v_max_purged_seq, now())
        on conflict (user_id) do update
          set purged_through_seq = greatest(public.sync_purge_state.purged_through_seq, excluded.purged_through_seq),
              updated_at = excluded.updated_at;
      end if;
    exception when others then
      raise warning 'purge_tombstones failed for user %: %', v_uid, sqlerrm;
    end;
  end loop;
end;
$$;

-- ── 4. Welcome email dispatches: respect legacy metadata & reclaim stuck claims ─
alter table public.welcome_email_dispatches
  drop constraint if exists welcome_email_dispatches_status_check;

alter table public.welcome_email_dispatches
  add constraint welcome_email_dispatches_status_check
  check (status in ('sending', 'sent', 'failed'));

alter table public.welcome_email_dispatches
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.claim_welcome_email_dispatch(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_claimed uuid;
begin
  if p_user_id is null then
    return false;
  end if;

  -- Skip legacy users already stamped in raw_user_meta_data
  if exists (
    select 1
    from auth.users
    where id = p_user_id
      and (raw_user_meta_data ->> 'welcome_email_sent_at') is not null
  ) then
    return false;
  end if;

  -- Atomic insert OR reclaim failed / stale (> 5 min) sending claim
  insert into public.welcome_email_dispatches (user_id, status, updated_at)
  values (p_user_id, 'sending', now())
  on conflict (user_id) do update
  set status = 'sending', updated_at = now()
  where public.welcome_email_dispatches.status = 'failed'
     or (
       public.welcome_email_dispatches.status = 'sending'
       and public.welcome_email_dispatches.updated_at < now() - interval '5 minutes'
     )
  returning user_id into v_claimed;

  return v_claimed is not null;
end;
$$;

revoke all on function public.claim_welcome_email_dispatch(uuid) from public;
grant execute on function public.claim_welcome_email_dispatch(uuid) to service_role;

-- ── 5. Reopen resolved tickets automatically on user reply/comment ────────────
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

-- ── 6. Fast aggregate user stats RPC for admin-users (avoids 100k user scan) ─
create or replace function public.get_admin_user_stats()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'total', count(*),
    'verified', count(*) filter (where email_confirmed_at is not null),
    'unverified', count(*) filter (where email_confirmed_at is null),
    'banned', count(*) filter (where banned_until is not null and banned_until > now()),
    'admins', count(*) filter (where raw_app_meta_data ->> 'role' = 'admin'),
    'newLast7Days', count(*) filter (where created_at >= now() - interval '7 days'),
    'newLast30Days', count(*) filter (where created_at >= now() - interval '30 days')
  )
  from auth.users;
$$;

revoke all on function public.get_admin_user_stats() from public, anon, authenticated;
grant execute on function public.get_admin_user_stats() to service_role;
