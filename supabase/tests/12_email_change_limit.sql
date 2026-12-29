-- ============================================================================
-- Sanchay: pgTAP tests for 365-day email change limit (request + completion),
-- admin/dashboard direct updates, SQL Editor override, JWT admin override,
-- and unconfirmed requests not counting.
-- ============================================================================

begin;
select plan(19);

-- Seed test users
insert into auth.users (id, email, email_change) values
  ('20000000-0000-4000-8000-000000000001', 'ec_user1@sanchay.local', ''),
  ('20000000-0000-4000-8000-000000000002', 'ec_admin@sanchay.local', '');

-- 1. Internal tables locked down
select ok(
  not has_table_privilege('authenticated', 'public.email_change_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.email_change_overrides', 'SELECT'),
  'authenticated has no direct access to email_change tables'
);

-- 2. No webhook notice_sent_at column exists
select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'email_change_events'
      and column_name = 'notice_sent_at'
  ),
  'email_change_events has no webhook notice_sent_at column'
);

-- 3. Initially eligible
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.get_email_change_eligibility()->>'eligible')::boolean, true, 'user is initially eligible to change email');

-- 4. Unconfirmed request succeeds and records NO completed event
select lives_ok(
  $$update auth.users set email_change = 'ec_pending@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  'first unconfirmed email_change request is allowed'
);
select is(
  (select count(*)::int from public.email_change_events where user_id = '20000000-0000-4000-8000-000000000001'),
  0,
  'unconfirmed email_change request does not write an event'
);

-- 5. Completing the change records 1 event
select lives_ok(
  $$update auth.users set email = 'ec_new1@sanchay.local', email_change = '' where id = '20000000-0000-4000-8000-000000000001'$$,
  'first email change completion succeeds'
);
select is(
  (select count(*)::int from public.email_change_events where user_id = '20000000-0000-4000-8000-000000000001'),
  1,
  'completed email change inserts exactly one event'
);

-- 6. Eligibility now false within 365 days
select is((public.get_email_change_eligibility()->>'eligible')::boolean, false, 'user is ineligible immediately after changing email');

-- 7. Request path blocked BEFORE confirmation emails would go out
select throws_ok(
  $$update auth.users set email_change = 'ec_blocked@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'second email_change REQUEST within 365 days is blocked'
);

-- 8. Direct admin/dashboard UPDATE of auth.users.email is also blocked
select throws_ok(
  $$update auth.users set email = 'ec_direct_admin@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'direct admin/dashboard UPDATE of auth.users.email within 365 days is blocked'
);

-- 9. Non-admin cannot grant override
select throws_ok(
  $$select public.admin_grant_email_change_override('20000000-0000-4000-8000-000000000001', 'Self override attempt')$$,
  '42501', null, 'non-admin cannot invoke admin_grant_email_change_override'
);

-- 10. Admin grants override via JWT app_metadata.role = 'admin'
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"role":"admin"}}', true);
select is(
  (public.admin_grant_email_change_override('20000000-0000-4000-8000-000000000001', 'Support ticket #42')->>'ok')::boolean,
  true,
  'admin can grant email change override via JWT app_metadata.role'
);

-- 11. Request with override succeeds and does NOT consume the override
select lives_ok(
  $$update auth.users set email_change = 'ec_override@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  'email_change request succeeds with active override'
);
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.get_email_change_eligibility()->>'hasOverride')::boolean, true, 'unconfirmed request does not consume active override');

-- 12. Completion consumes override and logs overridden_by_admin = true
select lives_ok(
  $$update auth.users set email = 'ec_override@sanchay.local', email_change = '' where id = '20000000-0000-4000-8000-000000000001'$$,
  'email change completion succeeds with active override'
);
select is(
  (select overridden_by_admin from public.email_change_events where user_id = '20000000-0000-4000-8000-000000000001' order by changed_at desc, id desc limit 1),
  true,
  'overridden completion is audited with overridden_by_admin = true'
);

-- 13. Next request is blocked again after override is consumed
select throws_ok(
  $$update auth.users set email_change = 'ec_after_consumed@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'subsequent request is blocked once override is consumed'
);

-- 14. SQL Editor override (empty auth.jwt()) permits a direct dashboard/admin email update
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);
insert into public.email_change_overrides (user_id, actor_user_id, reason, expires_at)
values ('20000000-0000-4000-8000-000000000001', null, 'SQL Editor manual override', now() + interval '48 hours');
select lives_ok(
  $$update auth.users set email = 'ec_sql_editor@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  'SQL Editor direct insert override allows direct auth.users.email update'
);

-- 15. After 365+ days, change is allowed again without override
update public.email_change_events
set changed_at = now() - interval '366 days'
where user_id = '20000000-0000-4000-8000-000000000001';
select lives_ok(
  $$update auth.users set email_change = 'ec_next_year@sanchay.local' where id = '20000000-0000-4000-8000-000000000001'$$,
  'email change request is allowed again after 365 days'
);

select * from finish();
rollback;
