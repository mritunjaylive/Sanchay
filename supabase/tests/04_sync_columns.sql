-- ============================================================================
-- Sanchay: pgTAP guard for sync_push column whitelist, DML lockdown, isolation
--
-- Regression cover for migration 21/22: the whitelist in
-- public.sync_table_columns() must match the real schema exactly, otherwise
-- sync_push silently drops columns or rejects NOT NULL inserts.
-- ============================================================================

begin;
select plan(66);

-- 1-38: whitelist == real columns, both directions, for every synced table
select is_empty(
  format($q$
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = %L
    except
    select jsonb_array_elements_text(public.sync_table_columns() -> %L)
  $q$, t, t),
  t || ': every real column is whitelisted in sync_table_columns()'
)
from unnest(array[
  'profiles','accounts','loan_terms','categories','tags','categorization_rules',
  'people','person_entries','recurring_rules','recurring_overrides','subscription_decisions','goals','goal_contributions',
  'transactions','transaction_tags','transaction_splits','attachments','budgets',
  'saved_filters','notifications'
]) as t;

select is_empty(
  format($q$
    select jsonb_array_elements_text(public.sync_table_columns() -> %L)
    except
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = %L
  $q$, t, t),
  t || ': whitelist names no column that does not exist'
)
from unnest(array[
  'profiles','accounts','loan_terms','categories','tags','categorization_rules',
  'people','person_entries','recurring_rules','recurring_overrides','subscription_decisions','goals','goal_contributions',
  'transactions','transaction_tags','transaction_splits','attachments','budgets',
  'saved_filters','notifications'
]) as t;

-- 39-57: clients must write through sync_push, not directly
select ok(
  not (
    has_table_privilege('authenticated', 'public.' || t, 'INSERT')
    or has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
    or has_table_privilege('authenticated', 'public.' || t, 'DELETE')
  ),
  t || ': authenticated has no direct INSERT/UPDATE/DELETE'
)
from unnest(array[
  'profiles','accounts','loan_terms','categories','tags','categorization_rules',
  'people','person_entries','recurring_rules','recurring_overrides','subscription_decisions','goals','goal_contributions',
  'transactions','transaction_tags','transaction_splits','attachments','budgets',
  'saved_filters','notifications'
]) as t;

-- Functional checks as user A
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'sync_cols_a@sanchay.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'sync_cols_b@sanchay.local');

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);

create temp table push_a as
select public.sync_push('[
  {"table":"goals","row":{"id":"9a000000-0000-4000-8000-000000000001","name":"Trip","target_minor":100000,"currency":"INR","created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z"}},
  {"table":"budgets","row":{"id":"9b000000-0000-4000-8000-000000000001","amount_minor":5000,"effective_from":"2026-12","rollover":true,"created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z"}}
]'::jsonb) as j;

-- 55-58
select is((select jsonb_array_length(j -> 'accepted') from push_a), 2,
  'goal and budget pushes are both accepted');
select is((select jsonb_array_length(j -> 'rejected') from push_a), 0,
  'nothing is rejected (goals.currency is not dropped)');
select is((select currency from public.goals where id = '9a000000-0000-4000-8000-000000000001'), 'INR',
  'goals.currency round-trips through sync_push');
select is((select rollover from public.budgets where id = '9b000000-0000-4000-8000-000000000001'), true,
  'budgets.rollover round-trips through sync_push');

-- Isolation: user B cannot overwrite A's row by reusing its id
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);

create temp table push_b as
select public.sync_push('[
  {"table":"goals","row":{"id":"9a000000-0000-4000-8000-000000000001","name":"Hijacked","target_minor":1,"currency":"USD","created_at":"2026-12-02T00:00:00Z","updated_at":"2026-12-02T00:00:00Z"}}
]'::jsonb) as j;

-- 59-60
select is((select jsonb_array_length(j -> 'accepted') from push_b), 0,
  'user B cannot push a row that reuses user A''s id');
select is((select name from public.goals where id = '9a000000-0000-4000-8000-000000000001'), 'Trip',
  'user A''s goal is unchanged after the attempted overwrite');

select * from finish();
rollback;
