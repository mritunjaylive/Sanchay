-- ============================================================================
-- Sanchay: pgTAP tests for public.subscription_decisions
-- Proves strict per-user RLS isolation, ban enforcement, direct DML denial,
-- check constraints, sync_push/sync_pull round-trip, and tombstone purge.
-- ============================================================================

begin;
select plan(11);

insert into auth.users (id, email)
values
  ('f1111111-1111-4111-8111-111111111111', 'alice_sub@sanchay.local'),
  ('f2222222-2222-4222-8222-222222222222', 'bob_sub@sanchay.local')
on conflict (id) do nothing;

-- 1-2. Check constraints reject invalid decision and non-positive last_amount_minor
select throws_ok(
  $$insert into public.subscription_decisions (id, user_id, fingerprint, payee_norm, decision, created_at, updated_at)
    values ('e1111111-1111-4111-8111-000000000001', 'f1111111-1111-4111-8111-111111111111', 'fp1', 'netflix', 'maybe', now(), now())$$,
  '23514',
  null,
  '1. Check constraint rejects invalid decision value'
);

select throws_ok(
  $$insert into public.subscription_decisions (id, user_id, fingerprint, payee_norm, decision, last_amount_minor, created_at, updated_at)
    values ('e1111111-1111-4111-8111-000000000002', 'f1111111-1111-4111-8111-111111111111', 'fp2', 'netflix', 'ignored', 0, now(), now())$$,
  '23514',
  null,
  '2. Check constraint rejects zero last_amount_minor'
);

-- 3. Direct DML denied for authenticated role
select ok(
  not (
    has_table_privilege('authenticated', 'public.subscription_decisions', 'INSERT')
    or has_table_privilege('authenticated', 'public.subscription_decisions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.subscription_decisions', 'DELETE')
  ),
  '3. authenticated has no direct INSERT/UPDATE/DELETE on subscription_decisions'
);

-- 4-6. sync_push and sync_pull round-trip as Alice
select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"f1111111-1111-4111-8111-111111111111"}', true);

create temp table sd_push_a as
select public.sync_push('[
  {"table":"subscription_decisions","row":{
    "id":"e2222222-2222-4222-8222-000000000001",
    "fingerprint":"netflix|INR|monthly",
    "payee_norm":"netflix",
    "decision":"not_subscription",
    "last_amount_minor":64900,
    "currency":"INR",
    "created_at":"2026-12-27T09:00:00Z",
    "updated_at":"2026-12-27T09:00:00Z"
  }}
]'::jsonb) as j;

select is((select jsonb_array_length(j -> 'accepted') from sd_push_a), 1,
  '4. sync_push accepts valid subscription_decisions row');
select is((select jsonb_array_length(j -> 'rejected') from sd_push_a), 0,
  '5. sync_push rejects nothing for valid subscription_decisions row');

create temp table sd_pull_a as
select public.sync_pull(0, array['subscription_decisions'], 50, false, true) as j;

select is((select jsonb_array_length(j -> 'rows') from sd_pull_a), 1,
  '6. Alice can pull her own subscription_decisions row');

-- 7-9. Strict isolation: Bob cannot pull, SELECT via RLS, or overwrite Alice's row
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"f2222222-2222-4222-8222-222222222222"}', true);

create temp table sd_pull_b as
select public.sync_pull(0, array['subscription_decisions'], 50, false, true) as j;

select is((select jsonb_array_length(j -> 'rows') from sd_pull_b), 0,
  '7. Bob cannot pull Alice''s subscription_decisions row');

set local role authenticated;
select is((select count(*)::int from public.subscription_decisions), 0,
  '8. RLS blocks Bob from reading Alice''s subscription_decisions row');
reset role;

create temp table sd_push_b as
select public.sync_push('[
  {"table":"subscription_decisions","row":{
    "id":"e2222222-2222-4222-8222-000000000001",
    "fingerprint":"netflix|INR|monthly",
    "payee_norm":"netflix",
    "decision":"ignored",
    "created_at":"2026-12-27T10:00:00Z",
    "updated_at":"2026-12-27T10:00:00Z"
  }}
]'::jsonb) as j;

select is(
  (select jsonb_array_length(j -> 'accepted') from sd_push_b) = 0
  and (select decision from public.subscription_decisions where id = 'e2222222-2222-4222-8222-000000000001') = 'not_subscription',
  true,
  '9. Bob cannot overwrite Alice''s subscription_decisions row by reusing its id'
);

-- 10. Ban enforcement blocks banned user from reading own subscription_decisions
update auth.users set banned_until = now() + interval '1 day'
where id = 'f1111111-1111-4111-8111-111111111111';
select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"f1111111-1111-4111-8111-111111111111"}', true);

set local role authenticated;
select is((select count(*)::int from public.subscription_decisions), 0,
  '10. Banned user sees zero subscription_decisions rows via RLS');
reset role;

update auth.users set banned_until = null
where id = 'f1111111-1111-4111-8111-111111111111';

-- 11. purge_tombstones removes aged soft-deleted subscription_decisions
update public.subscription_decisions
set deleted_at = now() - interval '100 days', updated_at = now() - interval '100 days'
where id = 'e2222222-2222-4222-8222-000000000001';

select public.purge_tombstones();

select is((select count(*)::int from public.subscription_decisions where id = 'e2222222-2222-4222-8222-000000000001'), 0,
  '11. purge_tombstones deletes aged subscription_decisions tombstone');

select * from finish();
rollback;
