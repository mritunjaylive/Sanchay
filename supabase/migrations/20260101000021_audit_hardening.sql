-- ============================================================================
-- Sanchay: Security, Atomic Account Wipe, Quota, & Sync Performance Hardening
-- ============================================================================

-- 1. Atomic user-data deletion RPC invoked inside a single transaction by delete-account Edge Function
create or replace function public.delete_user_data(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tables text[] := array[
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
    execute format('delete from public.%I where user_id = $1', v_tbl) using p_user_id;
  end loop;
end;
$$;

revoke all on function public.delete_user_data(uuid) from public;
grant execute on function public.delete_user_data(uuid) to service_role;

-- 2. Server-side 100 MB attachment storage quota enforcement trigger
create or replace function public.enforce_attachment_quota()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit bigint := 104857600; -- 100 MiB
  v_used bigint := 0;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  select coalesce(sum(size_bytes), 0)
  into v_used
  from public.attachments
  where user_id = new.user_id
    and deleted_at is null
    and id <> new.id;

  if v_used + coalesce(new.size_bytes, 0) > v_limit then
    raise exception 'Attachment storage quota exceeded (100 MB limit)'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_attachment_quota_trg on public.attachments;
create trigger enforce_attachment_quota_trg
  before insert or update on public.attachments
  for each row execute function public.enforce_attachment_quota();

-- 3. Same-user relational ownership verification on transactions
create or replace function public.verify_transaction_references_own()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.account_id is not null and not exists (
    select 1 from public.accounts where id = new.account_id and user_id = new.user_id
  ) then
    raise exception 'account_id does not belong to user';
  end if;

  if new.to_account_id is not null and not exists (
    select 1 from public.accounts where id = new.to_account_id and user_id = new.user_id
  ) then
    raise exception 'to_account_id does not belong to user';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.categories where id = new.category_id and user_id = new.user_id
  ) then
    raise exception 'category_id does not belong to user';
  end if;

  if new.person_id is not null and not exists (
    select 1 from public.people where id = new.person_id and user_id = new.user_id
  ) then
    raise exception 'person_id does not belong to user';
  end if;

  if new.recurring_rule_id is not null and not exists (
    select 1 from public.recurring_rules where id = new.recurring_rule_id and user_id = new.user_id
  ) then
    raise exception 'recurring_rule_id does not belong to user';
  end if;

  return new;
end;
$$;

drop trigger if exists verify_transaction_refs_own_trg on public.transactions;
create trigger verify_transaction_refs_own_trg
  before insert or update on public.transactions
  for each row execute function public.verify_transaction_references_own();

-- 4. Revoke direct INSERT/UPDATE/DELETE on synced tables from `authenticated`
--    so all mutations must pass through sync_push() guards (clamping, cap, sequence).
do $$
declare
  v_synced text[] := array[
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules', 'people',
    'recurring_rules', 'recurring_overrides', 'goals', 'goal_contributions',
    'transactions', 'transaction_tags', 'transaction_splits', 'attachments',
    'budgets', 'saved_filters', 'notifications'
  ];
  v_tbl text;
begin
  foreach v_tbl in array v_synced loop
    execute format('revoke insert, update, delete on public.%I from authenticated', v_tbl);
  end loop;
end;
$$;

-- 5. Optimized sync_push (uses lock_timeout instead of pg_sleep polling, static column schema cache, security definer)
create or replace function public.sync_push(changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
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
  v_table_columns jsonb := '{
    "profiles": ["id","user_id","display_name","base_currency","locale","time_zone","theme","accent","default_account_id","hide_balances","week_start","month_start_day","onboarded_at","notification_prefs","created_at","updated_at","deleted_at","server_seq","version"],
    "accounts": ["id","user_id","name","kind","currency","opening_balance_minor","opening_billed_minor","opening_date","icon","color","sort_order","archived_at","exclude_from_net_worth","credit_limit_minor","statement_day","due_day","current_value_minor","valued_at","note","created_at","updated_at","deleted_at","server_seq","version"],
    "loan_terms": ["id","user_id","account_id","direction","counterparty","principal_minor","annual_rate_bps","tenure_months","start_date","first_emi_date","emi_minor","payment_day","interest_category_id","rate_type","created_at","updated_at","deleted_at","server_seq","version"],
    "categories": ["id","user_id","name","kind","parent_id","icon","color","sort_order","archived_at","system_key","created_at","updated_at","deleted_at","server_seq","version"],
    "tags": ["id","user_id","name","color","created_at","updated_at","deleted_at","server_seq","version"],
    "categorization_rules": ["id","user_id","name","match_field","match_type","pattern","target_type","category_id","account_id","tag_ids","priority","enabled","created_at","updated_at","deleted_at","server_seq","version"],
    "people": ["id","user_id","name","phone","note","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_rules": ["id","user_id","title","type","account_id","to_account_id","amount_minor","category_id","payee","note","freq","interval","by_weekday","by_month_day","start_date","end_date","max_count","mode","remind_days_before","paused_at","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_overrides": ["id","user_id","rule_id","occurrence_date","action","new_date","new_amount_minor","created_at","updated_at","deleted_at","server_seq","version"],
    "goals": ["id","user_id","name","target_minor","target_date","icon","color","linked_account_id","completed_at","created_at","updated_at","deleted_at","server_seq","version"],
    "goal_contributions": ["id","user_id","goal_id","amount_minor","occurred_on","note","created_at","updated_at","deleted_at","server_seq","version"],
    "transactions": ["id","user_id","type","account_id","amount_minor","occurred_on","occurred_time","category_id","to_account_id","to_amount_minor","payee","note","payment_method","fx_rate","base_amount_minor","recurring_rule_id","recurring_occurrence_date","person_id","iou_direction","source","adjustment_sign","created_at","updated_at","deleted_at","server_seq","version"],
    "transaction_tags": ["id","user_id","transaction_id","tag_id","created_at","updated_at","deleted_at","server_seq","version"],
    "transaction_splits": ["id","user_id","transaction_id","category_id","amount_minor","note","created_at","updated_at","deleted_at","server_seq","version"],
    "attachments": ["id","user_id","transaction_id","storage_path","mime_type","size_bytes","width","height","upload_state","created_at","updated_at","deleted_at","server_seq","version"],
    "budgets": ["id","user_id","category_id","amount_minor","effective_from","rollover_enabled","alert_thresholds","created_at","updated_at","deleted_at","server_seq","version"],
    "saved_filters": ["id","user_id","name","filter","created_at","updated_at","deleted_at","server_seq","version"],
    "notifications": ["id","user_id","kind","title","body","payload","read_at","dedupe_key","created_at","updated_at","deleted_at","server_seq","version"]
  }'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if jsonb_array_length(changes) > 100 then
    raise exception 'Too many changes (max 100 per call)' using errcode = '54000';
  end if;

  -- Wait cleanly up to 3s for concurrent device sync instead of polling with pg_sleep
  set local lock_timeout = '3000ms';
  begin
    perform pg_advisory_xact_lock(v_lock_key);
  exception when lock_not_available then
    raise exception 'sync_busy: another sync for this account is still running; retry shortly'
      using errcode = '55P03';
  end;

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

-- 6. Optimized purge_tombstones: scan only users that actually have expired tombstones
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
