-- ============================================================================
-- Sanchay: fix sync_push column whitelist + backfill daily-reminder prefs
--
-- Migration 21 hard-coded the per-table column whitelist inside sync_push, and
-- two entries were wrong:
--   * budgets: listed "rollover_enabled" but the column is "rollover", so the
--     rollover flag was silently dropped on every sync.
--   * goals: "currency" (NOT NULL, no default) was missing, so every goal insert
--     was rejected by the server and goals never synced.
-- The whitelist now lives in public.sync_table_columns() so a pgTAP test
-- (supabase/tests/04_sync_columns.sql) can compare it with the real schema.
-- Also resets lock_timeout once the per-user advisory lock is held.
-- ============================================================================

create or replace function public.sync_table_columns()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select '{
    "profiles": ["id","user_id","display_name","base_currency","locale","time_zone","theme","accent","default_account_id","hide_balances","week_start","month_start_day","onboarded_at","notification_prefs","created_at","updated_at","deleted_at","server_seq","version"],
    "accounts": ["id","user_id","name","kind","currency","opening_balance_minor","opening_billed_minor","opening_date","icon","color","sort_order","archived_at","exclude_from_net_worth","credit_limit_minor","statement_day","due_day","current_value_minor","valued_at","note","created_at","updated_at","deleted_at","server_seq","version"],
    "loan_terms": ["id","user_id","account_id","direction","counterparty","principal_minor","annual_rate_bps","tenure_months","start_date","first_emi_date","emi_minor","payment_day","interest_category_id","rate_type","created_at","updated_at","deleted_at","server_seq","version"],
    "categories": ["id","user_id","name","kind","parent_id","icon","color","sort_order","archived_at","system_key","created_at","updated_at","deleted_at","server_seq","version"],
    "tags": ["id","user_id","name","color","created_at","updated_at","deleted_at","server_seq","version"],
    "categorization_rules": ["id","user_id","name","match_field","match_type","pattern","target_type","category_id","account_id","tag_ids","priority","enabled","created_at","updated_at","deleted_at","server_seq","version"],
    "people": ["id","user_id","name","phone","note","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_rules": ["id","user_id","title","type","account_id","to_account_id","amount_minor","category_id","payee","note","freq","interval","by_weekday","by_month_day","start_date","end_date","max_count","mode","remind_days_before","paused_at","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_overrides": ["id","user_id","rule_id","occurrence_date","action","new_date","new_amount_minor","created_at","updated_at","deleted_at","server_seq","version"],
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
  v_table_columns jsonb := public.sync_table_columns();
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

  -- The 3 s budget above is only for acquiring the per-user lock. Restore the
  -- session default so it does not also cap every row lock taken by the writes below.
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

-- ----------------------------------------------------------------------------
-- Daily-reminder preferences now live in profiles.notification_prefs (the
-- client writes them there and push-dispatch reads them). Copy the values users
-- previously saved in auth metadata so existing reminders keep firing.
-- ----------------------------------------------------------------------------
update public.profiles p
set notification_prefs = coalesce(p.notification_prefs, '{}'::jsonb) || jsonb_strip_nulls(
      jsonb_build_object(
        'daily_reminder_enabled',       u.raw_user_meta_data -> 'daily_reminder_enabled',
        'daily_reminder_time',          u.raw_user_meta_data -> 'daily_reminder_time',
        'daily_reminder_tz_offset_min', u.raw_user_meta_data -> 'daily_reminder_tz_offset_min'
      )
    ),
    updated_at = now()
from auth.users u
where u.id = p.user_id
  and p.deleted_at is null
  and u.raw_user_meta_data ? 'daily_reminder_enabled'
  and not (coalesce(p.notification_prefs, '{}'::jsonb) ? 'daily_reminder_enabled');
