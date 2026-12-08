-- ================================================================
-- Sanchay: Add categorization_rules table, RLS, trigger, and sync whitelists
-- ================================================================

create table if not exists public.categorization_rules (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) > 0 and length(name) <= 100),
  match_field text not null check (match_field in ('payee', 'note', 'either')),
  match_type text not null check (match_type in ('contains', 'starts_with', 'exact')),
  pattern text not null check (length(pattern) > 0 and length(pattern) <= 200),
  target_type text not null check (target_type in ('expense', 'income', 'transfer', 'any')),
  category_id uuid references public.categories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  tag_ids jsonb not null default '[]'::jsonb,
  priority int not null default 100 check (priority >= 0),
  enabled boolean not null default true,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_seq bigint not null default 0,
  version int not null default 1
);

create index if not exists categorization_rules_user_seq_idx
  on public.categorization_rules (user_id, server_seq);

drop trigger if exists set_categorization_rules_server_seq on public.categorization_rules;
create trigger set_categorization_rules_server_seq
  before insert or update on public.categorization_rules
  for each row execute function public.set_server_seq();

alter table public.categorization_rules enable row level security;

drop policy if exists "categorization_rules_select_own" on public.categorization_rules;
create policy "categorization_rules_select_own" on public.categorization_rules
  for select using (user_id = auth.uid());

drop policy if exists "categorization_rules_insert_own" on public.categorization_rules;
create policy "categorization_rules_insert_own" on public.categorization_rules
  for insert with check (user_id = auth.uid());

drop policy if exists "categorization_rules_update_own" on public.categorization_rules;
create policy "categorization_rules_update_own" on public.categorization_rules
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Update sync_push whitelist to allow 'categorization_rules'
create or replace function public.sync_push(changes jsonb)
returns jsonb
language plpgsql
security invoker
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
  v_table_columns jsonb;
  v_lock_key bigint := hashtextextended('sanchay_sync_push:' || coalesce(auth.uid()::text, ''), 0);
  v_lock_tries int := 0;
  v_allowed_tables text[] := array[
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules',
    'recurring_rules', 'recurring_overrides', 'goals', 'goal_contributions',
    'transactions', 'transaction_tags', 'transaction_splits', 'attachments',
    'budgets', 'saved_filters', 'notifications'
  ];
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if jsonb_array_length(changes) > 100 then
    raise exception 'Too many changes (max 100 per call)' using errcode = '54000';
  end if;

  select jsonb_object_agg(t.table_name, t.columns)
  into v_table_columns
  from (
    select c.relname as table_name, jsonb_agg(a.attname) as columns
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid
    where c.relnamespace = 'public'::regnamespace
      and a.attnum > 0
      and not a.attisdropped
      and c.relname = any(v_allowed_tables)
    group by c.relname
  ) t;

  while not pg_try_advisory_xact_lock(v_lock_key) loop
    v_lock_tries := v_lock_tries + 1;
    if v_lock_tries > 16 then
      raise exception 'sync_busy: another sync for this account is still running; retry shortly'
        using errcode = '55P03';
    end if;
    perform pg_sleep(0.25);
  end loop;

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

-- Update sync_pull whitelist to allow 'categorization_rules'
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
    'profiles', 'accounts', 'loan_terms', 'categories', 'tags', 'categorization_rules',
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

-- Update purge_tombstones to include 'categorization_rules'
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
    'goals', 'recurring_rules', 'categorization_rules', 'tags', 'categories', 'accounts', 'profiles'
  ];
  v_user record;
  v_max_purged_seq bigint;
  v_seq bigint;
  v_row_id uuid;
begin
  for v_user in select id from auth.users loop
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
          ) into v_seq using v_user.id, v_cutoff;

          if v_seq > v_max_purged_seq then
            v_max_purged_seq := v_seq;
          end if;
        exception when foreign_key_violation then
          for v_row_id in
            execute format(
              'select id from public.%I where user_id = $1 and deleted_at is not null and deleted_at < $2',
              v_tbl
            ) using v_user.id, v_cutoff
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
        values (v_user.id, v_max_purged_seq, now())
        on conflict (user_id) do update
          set purged_through_seq = greatest(public.sync_purge_state.purged_through_seq, excluded.purged_through_seq),
              updated_at = excluded.updated_at;
      end if;
    exception when others then
      raise warning 'purge_tombstones failed for user %: %', v_user.id, sqlerrm;
    end;
  end loop;
end;
$$;
