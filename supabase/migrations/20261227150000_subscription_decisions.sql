-- ============================================================================
-- Sanchay: Synced subscription detection decisions (`public.subscription_decisions`)
--
-- Stores per-user Ignore / Not-a-subscription decisions so they sync across
-- devices and survive backup/restore. Each user may access only their own rows;
-- direct client DML is revoked (writes go through sync_push()).
-- ============================================================================

-- ── 1. Table, indexes, server_seq trigger, RLS ──────────────────────────────
create table if not exists public.subscription_decisions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  fingerprint text not null check (length(fingerprint) between 1 and 200),
  payee_norm text not null check (length(payee_norm) between 1 and 160),
  decision text not null check (decision in ('ignored', 'not_subscription')),
  last_amount_minor bigint check (last_amount_minor is null or last_amount_minor > 0),
  currency char(3),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_seq bigint not null default 0,
  version int not null default 1
);

create index if not exists subscription_decisions_user_seq_idx
  on public.subscription_decisions (user_id, server_seq);

create index if not exists subscription_decisions_user_fingerprint_idx
  on public.subscription_decisions (user_id, fingerprint) where deleted_at is null;

drop trigger if exists set_subscription_decisions_server_seq on public.subscription_decisions;
create trigger set_subscription_decisions_server_seq
  before insert or update on public.subscription_decisions
  for each row execute function public.set_server_seq();

alter table public.subscription_decisions enable row level security;

drop policy if exists "subscription_decisions_select_own" on public.subscription_decisions;
create policy "subscription_decisions_select_own" on public.subscription_decisions
  for select using (user_id = auth.uid() and not public.is_current_user_banned());

drop policy if exists "subscription_decisions_insert_own" on public.subscription_decisions;
create policy "subscription_decisions_insert_own" on public.subscription_decisions
  for insert with check (user_id = auth.uid() and not public.is_current_user_banned());

drop policy if exists "subscription_decisions_update_own" on public.subscription_decisions;
create policy "subscription_decisions_update_own" on public.subscription_decisions
  for update using (user_id = auth.uid() and not public.is_current_user_banned())
  with check (user_id = auth.uid() and not public.is_current_user_banned());

revoke insert, update, delete on public.subscription_decisions from authenticated;

-- ── 2. sync_table_columns() (includes last_reconciled_at + subscription_decisions)
create or replace function public.sync_table_columns()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select '{
    "profiles": ["id","user_id","display_name","base_currency","locale","time_zone","theme","accent","default_account_id","hide_balances","week_start","month_start_day","onboarded_at","notification_prefs","created_at","updated_at","deleted_at","server_seq","version"],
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
  'Whitelist of columns sync_push may write, per synced table. supabase/tests/04_sync_columns.sql fails if it drifts from the real schema; update both whenever a synced table gains or loses a column.';

revoke all on function public.sync_table_columns() from public;
grant execute on function public.sync_table_columns() to authenticated, service_role;

-- ── 3. sync_push(jsonb) ─────────────────────────────────────────────────────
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

-- ── 4. sync_pull(...) ───────────────────────────────────────────────────────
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
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules', 'people', 'person_entries',
    'recurring_rules', 'recurring_overrides', 'subscription_decisions', 'goals', 'goal_contributions',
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

-- ── 5. purge_tombstones() ───────────────────────────────────────────────────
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
    'subscription_decisions', 'person_entries', 'notifications', 'saved_filters', 'budgets', 'transactions', 'loan_terms',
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

-- ── 6. delete_user_data(uuid) ───────────────────────────────────────────────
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

-- ============================================================================
-- ROLLBACK (run manually if reverting this migration):
--
-- Restore sync_table_columns(), sync_push(), sync_pull(), purge_tombstones(),
-- and delete_user_data() without 'subscription_decisions', then:
-- drop table if exists public.subscription_decisions;
-- ============================================================================
