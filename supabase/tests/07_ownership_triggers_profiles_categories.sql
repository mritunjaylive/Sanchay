-- ============================================================================
-- Sanchay: pgTAP Tests for Same-User Ownership Triggers on categories & profiles
-- ============================================================================

begin;
select plan(6);

insert into auth.users (id, email)
values
  ('e1111111-1111-4111-8111-111111111111', 'alice_own@sanchay.local'),
  ('e2222222-2222-4222-8222-222222222222', 'bob_own@sanchay.local')
on conflict (id) do nothing;

insert into public.categories (id, user_id, name, kind, created_at, updated_at)
values
  ('f1111111-1111-4111-8111-111111111111', 'e1111111-1111-4111-8111-111111111111', 'Alice Root', 'expense', now(), now()),
  ('f2222222-2222-4222-8222-222222222222', 'e2222222-2222-4222-8222-222222222222', 'Bob Root', 'expense', now(), now())
on conflict (id) do nothing;

insert into public.accounts (id, user_id, name, kind, currency, opening_balance_minor, opening_date, created_at, updated_at)
values
  ('a1111111-1111-4111-8111-111111111111', 'e1111111-1111-4111-8111-111111111111', 'Alice Bank', 'bank', 'INR', 0, '2026-01-01', now(), now()),
  ('a2222222-2222-4222-8222-222222222222', 'e2222222-2222-4222-8222-222222222222', 'Bob Bank', 'bank', 'INR', 0, '2026-01-01', now(), now())
on conflict (id) do nothing;

-- 1. Self-parent on categories is rejected
select throws_ok(
  $$insert into public.categories (id, user_id, parent_id, name, kind, created_at, updated_at)
    values ('f3333333-3333-4333-8333-333333333333', 'e1111111-1111-4111-8111-111111111111', 'f3333333-3333-4333-8333-333333333333', 'Self', 'expense', now(), now())$$,
  'P0001',
  'categories.parent_id cannot reference self',
  '1. categories.parent_id cannot reference self'
);

-- 2. Cross-user categories.parent_id on INSERT is rejected
select throws_ok(
  $$insert into public.categories (id, user_id, parent_id, name, kind, created_at, updated_at)
    values ('f4444444-4444-4444-8444-444444444444', 'e1111111-1111-4111-8111-111111111111', 'f2222222-2222-4222-8222-222222222222', 'Child', 'expense', now(), now())$$,
  'P0001',
  'categories.parent_id does not belong to user',
  '2. Cross-user categories.parent_id rejected on INSERT'
);

-- 3. Same-user categories.parent_id succeeds, then cross-user UPDATE is rejected
select lives_ok(
  $$insert into public.categories (id, user_id, parent_id, name, kind, created_at, updated_at)
    values ('f5555555-5555-4555-8555-555555555555', 'e1111111-1111-4111-8111-111111111111', 'f1111111-1111-4111-8111-111111111111', 'Alice Child', 'expense', now(), now())$$,
  '3. Same-user categories.parent_id allowed'
);

select throws_ok(
  $$update public.categories
    set parent_id = 'f2222222-2222-4222-8222-222222222222'
    where id = 'f5555555-5555-4555-8555-555555555555'$$,
  'P0001',
  'categories.parent_id does not belong to user',
  '4. Cross-user categories.parent_id rejected on UPDATE'
);

-- 5. Cross-user profiles.default_account_id is rejected
select throws_ok(
  $$insert into public.profiles (id, user_id, default_account_id, created_at, updated_at)
    values ('e1111111-1111-4111-8111-111111111111', 'e1111111-1111-4111-8111-111111111111', 'a2222222-2222-4222-8222-222222222222', now(), now())
    on conflict (id) do update set default_account_id = excluded.default_account_id$$,
  'P0001',
  'profiles.default_account_id does not belong to user',
  '5. Cross-user profiles.default_account_id rejected'
);

-- 6. Same-user profiles.default_account_id succeeds
select lives_ok(
  $$insert into public.profiles (id, user_id, default_account_id, created_at, updated_at)
    values ('e1111111-1111-4111-8111-111111111111', 'e1111111-1111-4111-8111-111111111111', 'a1111111-1111-4111-8111-111111111111', now(), now())
    on conflict (id) do update set default_account_id = excluded.default_account_id$$,
  '6. Same-user profiles.default_account_id allowed'
);

select * from finish();
rollback;
