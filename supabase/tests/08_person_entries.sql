-- ============================================================================
-- Sanchay: pgTAP tests for public.person_entries
-- Covers: RLS isolation, ban enforcement, ownership trigger, check constraints,
-- sync_push/sync_pull round trip, direct DML denied for authenticated, and
-- purge order (entries purged before people).
-- ============================================================================

begin;
select plan(13);

insert into auth.users (id, email)
values
  ('c1111111-1111-4111-8111-111111111111', 'alice_pe@sanchay.local'),
  ('c2222222-2222-4222-8222-222222222222', 'bob_pe@sanchay.local')
on conflict (id) do nothing;

insert into public.people (id, user_id, name, created_at, updated_at)
values
  ('d1111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'Alice Contact', now(), now()),
  ('d2222222-2222-4222-8222-222222222222', 'c2222222-2222-4222-8222-222222222222', 'Bob Contact', now(), now())
on conflict (id) do nothing;

-- 1. Ownership trigger rejects cross-user person_id
select throws_ok(
  $$insert into public.person_entries (id, user_id, person_id, direction, amount_minor, occurred_on, created_at, updated_at)
    values ('e1111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'd2222222-2222-4222-8222-222222222222', 'gave', 20000, '2026-12-01', now(), now())$$,
  'P0001',
  'person_id does not belong to user',
  '1. Ownership trigger rejects cross-user person_id'
);

-- 2-3. Check constraints reject zero/negative amount and invalid direction
select throws_ok(
  $$insert into public.person_entries (id, user_id, person_id, direction, amount_minor, occurred_on, created_at, updated_at)
    values ('e1111111-1111-4111-8111-111111111112', 'c1111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111111', 'gave', 0, '2026-12-01', now(), now())$$,
  '23514',
  null,
  '2. Check constraint rejects zero amount_minor'
);

select throws_ok(
  $$insert into public.person_entries (id, user_id, person_id, direction, amount_minor, occurred_on, created_at, updated_at)
    values ('e1111111-1111-4111-8111-111111111113', 'c1111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111111', 'lent', 500, '2026-12-01', now(), now())$$,
  '23514',
  null,
  '3. Check constraint rejects invalid direction'
);

-- 4. Direct DML denied for authenticated
select ok(
  not (
    has_table_privilege('authenticated', 'public.person_entries', 'INSERT')
    or has_table_privilege('authenticated', 'public.person_entries', 'UPDATE')
    or has_table_privilege('authenticated', 'public.person_entries', 'DELETE')
  ),
  '4. authenticated has no direct INSERT/UPDATE/DELETE on person_entries'
);

-- 5-7. sync_push accept + sync_pull round trip as Alice
select set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);

create temp table pe_push_a as
select public.sync_push('[
  {"table":"person_entries","row":{
    "id":"e2222222-2222-4222-8222-000000000001",
    "person_id":"d1111111-1111-4111-8111-111111111111",
    "direction":"gave",
    "amount_minor":20000,
    "occurred_on":"2026-12-01",
    "occurred_time":"09:30",
    "note":"Older due",
    "source":"manual",
    "created_at":"2026-12-01T09:30:00Z",
    "updated_at":"2026-12-01T09:30:00Z"
  }}
]'::jsonb) as j;

select is((select jsonb_array_length(j -> 'accepted') from pe_push_a), 1,
  '5. sync_push accepts valid person_entries row');
select is((select jsonb_array_length(j -> 'rejected') from pe_push_a), 0,
  '6. sync_push rejects nothing for valid person_entries row');

create temp table pe_pull_a as
select public.sync_pull(0, array['person_entries'], 50, false, true) as j;

select is((select jsonb_array_length(j -> 'rows') from pe_pull_a), 1,
  '7. sync_pull returns Alice''s person_entries row');

-- 8-9. RLS isolation & Bob cannot pull Alice's entry
select set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);

create temp table pe_pull_b as
select public.sync_pull(0, array['person_entries'], 50, false, true) as j;

select is((select jsonb_array_length(j -> 'rows') from pe_pull_b), 0,
  '8. Bob cannot pull Alice''s person_entries row');

set local role authenticated;
select is((select count(*)::int from public.person_entries), 0,
  '9. RLS isolates person_entries between users');
reset role;

-- 10. Ban enforcement blocks banned user from reading or pushing person_entries
update auth.users set banned_until = now() + interval '1 day'
where id = 'c1111111-1111-4111-8111-111111111111';
select set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);

set local role authenticated;
select is((select count(*)::int from public.person_entries), 0,
  '10. Banned user sees zero person_entries rows via RLS');
reset role;

select throws_ok(
  $$select public.sync_push('[]'::jsonb)$$,
  '42501',
  'Account is suspended',
  '11. Banned user cannot call sync_push'
);

update auth.users set banned_until = null
where id = 'c1111111-1111-4111-8111-111111111111';

-- 12-13. purge_tombstones purges old soft-deleted person_entries before people
update public.person_entries
set deleted_at = now() - interval '100 days', updated_at = now() - interval '100 days'
where id = 'e2222222-2222-4222-8222-000000000001';

update public.people
set deleted_at = now() - interval '100 days', updated_at = now() - interval '100 days'
where id = 'd1111111-1111-4111-8111-111111111111';

select public.purge_tombstones();

select is((select count(*)::int from public.person_entries where id = 'e2222222-2222-4222-8222-000000000001'), 0,
  '12. purge_tombstones deletes aged person_entries tombstone');
select is((select count(*)::int from public.people where id = 'd1111111-1111-4111-8111-111111111111'), 0,
  '13. purge_tombstones deletes aged people tombstone after child entry');

select * from finish();
rollback;
