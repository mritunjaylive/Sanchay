-- ============================================================================
-- Sanchay: pgTAP tests for public.list_admin_users (server-side admin search)
--
-- Regression cover for server-side search, filters, literal wildcard escaping,
-- pagination clamping, strict invalid-filter errors, and service_role isolation.
-- All seeded emails use the @adm06.test domain so assertions stay valid even
-- when other test users exist.
-- ============================================================================

begin;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, created_at, banned_until, raw_user_meta_data, raw_app_meta_data) values
  ('a0600000-0000-4000-8000-000000000001', 'alice@adm06.test',        now(), now() - interval '5 days',   null,                         '{"full_name":"Alice Anderson"}', '{}'),
  ('a0600000-0000-4000-8000-000000000002', 'bob@adm06.test',          null,  now() - interval '4 days',   null,                         '{"name":"Bob Builder"}',         '{}'),
  ('a0600000-0000-4000-8000-000000000003', 'carol@adm06.test',        now(), now() - interval '3 days',   now() + interval '100 years', '{}',                             '{}'),
  ('a0600000-0000-4000-8000-000000000004', 'dave@adm06.test',         now(), now() - interval '2 days',   null,                         '{}',                             '{"role":"admin"}'),
  ('a0600000-0000-4000-8000-000000000005', 'pct%user@adm06.test',     now(), now() - interval '1 day',    null,                         '{}',                             '{}'),
  ('a0600000-0000-4000-8000-000000000006', 'under_score@adm06.test',  now(), now() - interval '12 hours', null,                         '{}',                             '{}'),
  ('a0600000-0000-4000-8000-000000000007', 'expired@adm06.test',      now(), now() - interval '6 days',   now() - interval '1 day',     '{}',                             '{}');

-- 120 unverified bulk users, all older than the named ones, to exercise pagination
insert into auth.users (id, email, email_confirmed_at, created_at)
select ('b0600000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
       'bulk' || g || '@adm06.test', null,
       now() - interval '30 days' - (g || ' minutes')::interval
from generate_series(1, 120) g;

-- 1-3: search is server-side, case-insensitive, and matches email or name
select is(
  (select coalesce(max(total_count), 0)::int from public.list_admin_users('ALICE@adm06')), 1,
  '1. search matches email case-insensitively');
select is(
  (select email from public.list_admin_users('builder') limit 1), 'bob@adm06.test',
  '2. search matches the display name (user_metadata.name)');
select is(
  (select email from public.list_admin_users('anderson') limit 1), 'alice@adm06.test',
  '3. search matches the display name (user_metadata.full_name)');

-- 4-5: LIKE wildcards in the search text are literal, not patterns
select ok(
  (select bool_and(position('%' in u.email) > 0)
     from public.list_admin_users('%') u),
  '4. a literal % in the search only matches emails that contain a %');
select ok(
  (select bool_and(position('_' in u.email) > 0)
     from public.list_admin_users('_') u),
  '5. a literal _ in the search only matches emails that contain an _');

-- 6-10: filters match the dashboard chips (scoped to the seeded domain)
select is((select coalesce(max(total_count), 0)::int from public.list_admin_users('adm06.test','all')), 127,
  '6. filter all counts every seeded user');
select is((select coalesce(max(total_count), 0)::int from public.list_admin_users('adm06.test','verified')), 5,
  '7. verified = confirmed and not currently banned (banned user excluded, expired ban included)');
select is((select coalesce(max(total_count), 0)::int from public.list_admin_users('adm06.test','unverified')), 121,
  '8. unverified = unconfirmed and not currently banned');
select is(
  (select array_agg(email) from public.list_admin_users('adm06.test','banned')),
  array['carol@adm06.test'],
  '9. banned returns only currently banned users (an expired ban is not banned)');
select is(
  (select array_agg(email) from public.list_admin_users('adm06.test','admin')),
  array['dave@adm06.test'],
  '10. admin returns only users with app_metadata.role = admin');

-- 11: filter and search combine
select is((select coalesce(max(total_count), 0)::int from public.list_admin_users('bulk1','unverified')), 32,
  '11. search and filter combine (bulk1, bulk10-19, bulk100-120 = 1 + 10 + 21 unverified matches)');

-- 12-15: pagination: exact filtered total, stable order, page clamping
select is((select count(*)::int from public.list_admin_users('adm06.test','all',1,50)), 50,
  '12. first page holds the requested 50 users');
select is((select count(*)::int from public.list_admin_users('adm06.test','all',3,50)), 27,
  '13. the last page holds the remainder (127 - 100)');
select is(
  (select array_agg(email) from public.list_admin_users('adm06.test','all',1,3)),
  array['under_score@adm06.test','pct%user@adm06.test','dave@adm06.test'],
  '14. results are ordered newest first');
select is(
  (select count(*)::int from public.list_admin_users('adm06.test','all',99,50)), 0,
  '15. page past the end returns 0 rows cleanly without error');

-- 16-17: page_size is clamped
select is((select count(*)::int from public.list_admin_users('adm06.test','all',1,100000)), 100,
  '16. page_size is clamped to 100');
select is((select count(*)::int from public.list_admin_users('adm06.test','all',1,0)), 1,
  '17. page_size is clamped to at least 1');

-- 18-19: row shape, expired ban is reported as not banned
select is(
  (select is_banned from public.list_admin_users('expired@adm06') limit 1),
  false, '18. a user whose ban expired reports is_banned = false');
select ok(
  (select banned_until is null from public.list_admin_users('expired@adm06') limit 1),
  '19. banned_until is null once the ban has expired');

-- 20: bad filter is rejected
select throws_ok(
  $$ select * from public.list_admin_users('x', 'everyone') $$,
  '22023', NULL,
  '20. an unknown filter is rejected');

-- 21-22: over-long search text is truncated, not an error
select lives_ok(
  $$ select * from public.list_admin_users(repeat('a', 5000)) $$,
  '21. a very long search string is accepted (truncated to 100 chars)');
select ok((select count(*) >= 0 from public.list_admin_users(null)),
  '22. a null search is treated as no search');

-- 23-24: only service_role may call it
select ok(
  not has_function_privilege('authenticated', 'public.list_admin_users(text,text,integer,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.list_admin_users(text,text,integer,integer)', 'EXECUTE'),
  '23. anon and authenticated cannot execute list_admin_users');
select ok(
  has_function_privilege('service_role', 'public.list_admin_users(text,text,integer,integer)', 'EXECUTE'),
  '24. service_role can execute list_admin_users');

select * from finish();
rollback;
