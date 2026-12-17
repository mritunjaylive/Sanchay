-- ================================================================
-- Sanchay: Authenticated user-triggered Trash purge RPC + safe
-- multi-device tombstone watermark & initial active-only sync option.
--
-- IMPORTANT: Review in staging before running against production.
-- Rollback script: supabase/migrations/rollbacks/20261217000000_purge_deleted_transactions_and_watermark.down.sql
-- ================================================================

-- ── 1. User-callable batched purge RPC for deleted transactions ─────────────
create or replace function public.purge_old_deleted_transactions(
  p_older_than_days int default 0,
  p_ids uuid[] default null,
  p_batch_limit int default 1000
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_days int := greatest(coalesce(p_older_than_days, 0), 0);
  v_limit int := least(greatest(coalesce(p_batch_limit, 1000), 1), 5000);
  v_cutoff timestamptz := case when v_days > 0 then now() - make_interval(days => v_days) else null end;
  v_lock_key bigint := hashtextextended('sanchay_sync_push:' || coalesce(v_user_id::text, ''), 0);
  v_target_ids uuid[] := array[]::uuid[];
  v_attachment_paths text[] := array[]::text[];
  v_purged_count int := 0;
  v_max_purged_seq bigint := 0;
  v_child_seq bigint := 0;
  v_remaining int := 0;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if public.is_current_user_banned() then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  -- Serialize with sync_push for this user so concurrent deletes/edits cannot race.
  set local lock_timeout = '3000ms';
  begin
    perform pg_advisory_xact_lock(v_lock_key);
  exception when lock_not_available then
    raise exception 'sync_busy: another sync operation is in progress; retry shortly'
      using errcode = '55P03';
  end;
  set local lock_timeout = default;

  select
    coalesce(array_agg(t.id), array[]::uuid[]),
    coalesce(max(t.server_seq), 0)
  into v_target_ids, v_max_purged_seq
  from (
    select id, server_seq
    from public.transactions
    where user_id = v_user_id
      and deleted_at is not null
      and (p_ids is null or id = any(p_ids))
      and (v_cutoff is null or deleted_at < v_cutoff)
    order by deleted_at asc, id asc
    limit v_limit
  ) t;

  if array_length(v_target_ids, 1) is null then
    return jsonb_build_object(
      'purged_count', 0,
      'purged_ids', '[]'::jsonb,
      'max_purged_seq', 0,
      'attachment_paths', '[]'::jsonb,
      'remaining_deleted', 0,
      'has_more', false
    );
  end if;

  -- Capture attachment storage paths before deleting DB rows so client can best-effort clean Storage.
  select coalesce(array_agg(storage_path) filter (where storage_path is not null), array[]::text[])
  into v_attachment_paths
  from public.attachments
  where user_id = v_user_id
    and transaction_id = any(v_target_ids);

  -- Delete dependent child rows explicitly first & track highest purged child server_seq.
  with del_tags as (
    delete from public.transaction_tags
    where user_id = v_user_id
      and transaction_id = any(v_target_ids)
    returning server_seq
  )
  select coalesce(max(server_seq), 0) into v_child_seq from del_tags;
  if v_child_seq > v_max_purged_seq then v_max_purged_seq := v_child_seq; end if;

  with del_splits as (
    delete from public.transaction_splits
    where user_id = v_user_id
      and transaction_id = any(v_target_ids)
    returning server_seq
  )
  select coalesce(max(server_seq), 0) into v_child_seq from del_splits;
  if v_child_seq > v_max_purged_seq then v_max_purged_seq := v_child_seq; end if;

  with del_att as (
    delete from public.attachments
    where user_id = v_user_id
      and transaction_id = any(v_target_ids)
    returning server_seq
  )
  select coalesce(max(server_seq), 0) into v_child_seq from del_att;
  if v_child_seq > v_max_purged_seq then v_max_purged_seq := v_child_seq; end if;

  with del_tx as (
    delete from public.transactions
    where user_id = v_user_id
      and id = any(v_target_ids)
      and deleted_at is not null
    returning id, server_seq
  )
  select count(*), coalesce(max(server_seq), v_max_purged_seq)
  into v_purged_count, v_max_purged_seq
  from del_tx;

  if v_max_purged_seq > 0 then
    insert into public.sync_purge_state (user_id, purged_through_seq, updated_at)
    values (v_user_id, v_max_purged_seq, now())
    on conflict (user_id) do update
      set purged_through_seq = greatest(public.sync_purge_state.purged_through_seq, excluded.purged_through_seq),
          updated_at = excluded.updated_at;
  end if;

  select count(*) into v_remaining
  from public.transactions
  where user_id = v_user_id
    and deleted_at is not null
    and (p_ids is null or id = any(p_ids))
    and (v_cutoff is null or deleted_at < v_cutoff);

  return jsonb_build_object(
    'purged_count', v_purged_count,
    'purged_ids', to_jsonb(v_target_ids),
    'max_purged_seq', v_max_purged_seq,
    'attachment_paths', to_jsonb(v_attachment_paths),
    'remaining_deleted', v_remaining,
    'has_more', v_remaining > 0
  );
end;
$$;

revoke all on function public.purge_old_deleted_transactions(int, uuid[], int) from public, anon;
grant execute on function public.purge_old_deleted_transactions(int, uuid[], int) to authenticated;

-- ── 2. Safe no-op delete push when tombstone was already purged ───────────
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
        -- If an offline client pushes a delete for a row that no longer exists on the server
        -- (for example, already purged by another device), accept as a no-op so we don't resurrect
        -- a tombstone row or cause FK errors against deleted parent rows.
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

-- ── 3. sync_pull with optional p_include_deleted (Task 5.4) ──────────────
-- Drop previous 4-arg signature so PostgREST never hits ambiguous overload resolution.
drop function if exists public.sync_pull(bigint, text[], int, boolean);

create or replace function public.sync_pull(
  p_cursor bigint,
  p_tables text[],
  p_page_size int default 500,
  p_apply_overlap boolean default false,
  p_include_deleted boolean default true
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
  v_filter_deleted boolean := (p_cursor = 0 and not coalesce(p_include_deleted, true));
  v_allowed_tables text[] := array[
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules', 'people',
    'recurring_rules', 'recurring_overrides', 'goals', 'goal_contributions',
    'transactions', 'transaction_tags', 'transaction_splits', 'attachments',
    'budgets', 'saved_filters', 'notifications'
  ];
  v_table text;
  v_union_parts text[] := array[]::text[];
  v_max_seq_parts text[] := array[]::text[];
  v_full_query text;
  v_rows jsonb := '[]'::jsonb;
  v_next_cursor bigint := p_cursor;
  v_all_max_seq bigint := 0;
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
      'select %L as tbl, server_seq, row_to_json(t)::jsonb as r from public.%I t where user_id = $1 and server_seq > $2%s',
      v_table,
      v_table,
      case when v_filter_deleted then ' and deleted_at is null' else '' end
    );
    if v_filter_deleted then
      v_max_seq_parts := v_max_seq_parts || format(
        'select coalesce(max(server_seq), 0) as seq from public.%I where user_id = $1',
        v_table
      );
    end if;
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

  if not v_has_more and v_filter_deleted and array_length(v_max_seq_parts, 1) > 0 then
    execute format(
      'select coalesce(max(seq), 0) from (%s) s',
      array_to_string(v_max_seq_parts, ' union all ')
    )
    into v_all_max_seq
    using v_user_id;
    v_next_cursor := greatest(v_next_cursor, v_all_max_seq);
  end if;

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

revoke all on function public.sync_pull(bigint, text[], int, boolean, boolean) from public, anon;
grant execute on function public.sync_pull(bigint, text[], int, boolean, boolean) to authenticated;
