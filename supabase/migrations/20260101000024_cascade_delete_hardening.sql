-- ================================================================
-- Sanchay: Migration 24 — Harden ON DELETE CASCADE for full user deletion
-- Ensures deleting a user from auth.users cleanly cascades across all
-- 20 user-owned tables and all internal parent-child table FKs without
-- raising foreign key violation errors (23503).
-- ================================================================

do $$
declare
  v_fk record;
  v_spec record;
  v_del_clause text;
  v_already_ok boolean;
begin
  -- Helper list of (table_name, col_name, ref_schema, ref_table, ref_col, del_action: 'c' = CASCADE, 'n' = SET NULL)
  for v_spec in
    select * from (values
      -- User ownership FKs referencing auth.users(id)
      ('profiles',             'id',                  'auth',   'users',              'id', 'c'),
      ('profiles',             'user_id',             'auth',   'users',              'id', 'c'),
      ('accounts',             'user_id',             'auth',   'users',              'id', 'c'),
      ('categories',           'user_id',             'auth',   'users',              'id', 'c'),
      ('loan_terms',           'user_id',             'auth',   'users',              'id', 'c'),
      ('tags',                 'user_id',             'auth',   'users',              'id', 'c'),
      ('categorization_rules', 'user_id',             'auth',   'users',              'id', 'c'),
      ('people',               'user_id',             'auth',   'users',              'id', 'c'),
      ('transactions',         'user_id',             'auth',   'users',              'id', 'c'),
      ('transaction_tags',     'user_id',             'auth',   'users',              'id', 'c'),
      ('transaction_splits',   'user_id',             'auth',   'users',              'id', 'c'),
      ('attachments',          'user_id',             'auth',   'users',              'id', 'c'),
      ('budgets',              'user_id',             'auth',   'users',              'id', 'c'),
      ('recurring_rules',      'user_id',             'auth',   'users',              'id', 'c'),
      ('recurring_overrides',  'user_id',             'auth',   'users',              'id', 'c'),
      ('goals',                'user_id',             'auth',   'users',              'id', 'c'),
      ('goal_contributions',   'user_id',             'auth',   'users',              'id', 'c'),
      ('saved_filters',        'user_id',             'auth',   'users',              'id', 'c'),
      ('notifications',        'user_id',             'auth',   'users',              'id', 'c'),
      ('push_subscriptions',   'user_id',             'auth',   'users',              'id', 'c'),
      ('sync_purge_state',     'user_id',             'auth',   'users',              'id', 'c'),

      -- Internal parent-child FKs so cascading DELETE FROM auth.users never stalls on NO ACTION
      ('categories',           'parent_id',           'public', 'categories',         'id', 'n'),
      ('loan_terms',           'account_id',          'public', 'accounts',           'id', 'c'),
      ('loan_terms',           'interest_category_id','public', 'categories',         'id', 'n'),
      ('transactions',         'account_id',          'public', 'accounts',           'id', 'c'),
      ('transactions',         'to_account_id',       'public', 'accounts',           'id', 'c'),
      ('transactions',         'category_id',         'public', 'categories',         'id', 'n'),
      ('transaction_tags',     'transaction_id',      'public', 'transactions',       'id', 'c'),
      ('transaction_tags',     'tag_id',              'public', 'tags',               'id', 'c'),
      ('transaction_splits',   'transaction_id',      'public', 'transactions',       'id', 'c'),
      ('transaction_splits',   'category_id',         'public', 'categories',         'id', 'n'),
      ('attachments',          'transaction_id',      'public', 'transactions',       'id', 'c'),
      ('budgets',              'category_id',         'public', 'categories',         'id', 'n'),
      ('recurring_rules',      'account_id',          'public', 'accounts',           'id', 'c'),
      ('recurring_rules',      'to_account_id',       'public', 'accounts',           'id', 'c'),
      ('recurring_rules',      'category_id',         'public', 'categories',         'id', 'n'),
      ('recurring_overrides',  'rule_id',             'public', 'recurring_rules',    'id', 'c'),
      ('goals',                'linked_account_id',   'public', 'accounts',           'id', 'n'),
      ('goal_contributions',   'goal_id',             'public', 'goals',              'id', 'c'),
      ('categorization_rules', 'category_id',         'public', 'categories',         'id', 'n'),
      ('categorization_rules', 'account_id',          'public', 'accounts',           'id', 'n'),
      ('transactions',         'person_id',           'public', 'people',             'id', 'n')
    ) as t(tbl, col, ref_schema, ref_tbl, ref_col, act)
  loop
    v_del_clause := case when v_spec.act = 'c' then 'on delete cascade' else 'on delete set null' end;
    v_already_ok := false;

    -- Skip if target table does not exist in this environment
    if to_regclass('public.' || v_spec.tbl) is null then
      continue;
    end if;

    -- Drop existing FK(s) on this column that do not already match the desired ON DELETE action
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
