-- ============================================================================
-- Sanchay: pgTAP tests for server-enforced usernames, look-alike DB indexes,
-- trigger scoping, rate limiting (claim & lookup), permanent history after
-- account deletion, sync compatibility, and audited JWT admin override.
-- ============================================================================

begin;
select plan(39);

-- Seed test users
insert into auth.users (id, email) values
  ('10000000-0000-4000-8000-000000000001', 'uname_a@sanchay.local'),
  ('10000000-0000-4000-8000-000000000002', 'uname_b@sanchay.local'),
  ('10000000-0000-4000-8000-000000000003', 'uname_admin@sanchay.local');

-- 1. Normalization (1->l and 1->i)
select is(public.normalize_username('  @Adm_1n '), 'admln', 'normalize_username maps 1->l and strips @ and _');
select is(public.normalize_username_alt_i('  @Adm_1n '), 'admin', 'normalize_username_alt_i maps 1->i and strips @ and _');
select is(public.normalize_username('54nch4y_734m'), 'sanchayteam', 'normalize_username maps 0/1/3/4/5/7');

-- 2. Trigger allows normal INSERT (username = null) and blocks INSERT with username
select lives_ok(
  $$insert into public.profiles (id, user_id, display_name, base_currency, locale, time_zone, theme, accent, hide_balances, week_start, month_start_day, created_at, updated_at, version)
    values ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Alice', 'INR', 'en-IN', 'Asia/Kolkata', 'system', 'emerald', false, 1, 1, now(), now(), 1)$$,
  'normal profile INSERT with null username succeeds'
);
select lives_ok(
  $$insert into public.profiles (id, user_id, display_name, base_currency, locale, time_zone, theme, accent, hide_balances, week_start, month_start_day, created_at, updated_at, version)
    values ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Bob', 'INR', 'en-IN', 'Asia/Kolkata', 'system', 'emerald', false, 1, 1, now(), now(), 1)$$,
  'second normal profile INSERT succeeds'
);
select lives_ok(
  $$insert into public.profiles (id, user_id, display_name, base_currency, locale, time_zone, theme, accent, hide_balances, week_start, month_start_day, created_at, updated_at, version)
    values ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'Admin', 'INR', 'en-IN', 'Asia/Kolkata', 'system', 'emerald', false, 1, 1, now(), now(), 1)$$,
  'admin normal profile INSERT succeeds'
);
select throws_ok(
  $$insert into public.profiles (id, user_id, display_name, username, base_currency, locale, time_zone, theme, accent, hide_balances, week_start, month_start_day, created_at, updated_at, version)
    values ('10000000-0000-4000-8000-000000000099', '10000000-0000-4000-8000-000000000099', 'Evil', 'sneaky', 'INR', 'en-IN', 'Asia/Kolkata', 'system', 'emerald', false, 1, 1, now(), now(), 1)$$,
  '42501', null, 'direct INSERT with non-null username is blocked by trigger'
);

-- 3. All 11 reserved categories + offensive draft seeded
select ok(
  (select count(distinct category) from public.reserved_usernames) >= 12,
  'reserved_usernames covers all 11 groups plus offensive_draft'
);

-- 4. Server tables are not directly accessible to authenticated
select ok(
  not has_table_privilege('authenticated', 'public.reserved_usernames', 'SELECT')
  and not has_table_privilege('authenticated', 'public.username_history', 'SELECT')
  and not has_table_privilege('authenticated', 'public.username_claim_log', 'SELECT')
  and not has_table_privilege('authenticated', 'public.username_lookup_log', 'SELECT')
  and not has_table_privilege('authenticated', 'public.username_admin_audit', 'SELECT'),
  'authenticated has no direct access to username internal tables'
);

-- 5. User A claims a valid username; reserved, substring, leet, format denied
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select is((public.claim_or_change_username('adm1n')->>'error'), 'not_available', 'adm1n blocked via 1->i normalization');
select is((public.claim_or_change_username('ad_min')->>'error'), 'not_available', 'ad_min blocked via underscore normalization');
select is((public.claim_or_change_username('my_sanchay_vip')->>'error'), 'not_available', 'substring sanchay blocked');
select is((public.claim_or_change_username('9bad')->>'error'), 'invalid_format', 'leading digit rejected');
select is((public.claim_or_change_username('alice_')->>'error'), 'invalid_format', 'trailing underscore rejected');
select is((public.claim_or_change_username('ali__ce')->>'error'), 'invalid_format', 'double underscore rejected');

select is((public.claim_or_change_username('Alice_01')->>'ok')::boolean, true, 'first valid claim succeeds');
select is((select username from public.profiles where user_id = '10000000-0000-4000-8000-000000000001'), 'alice_01', 'username stored lowercased');
select ok(
  (select count(*) from public.username_claim_log where caller_user_id = '10000000-0000-4000-8000-000000000001') >= 7,
  'denied claim attempts commit to username_claim_log (not rolled back)'
);

-- 6. Normal UPDATEs (name, currency, avatar) still succeed when username is set;
--    direct username UPDATE is blocked!
select lives_ok(
  $$update public.profiles set display_name = 'Alice Updated', base_currency = 'USD', avatar_path = '10000000-0000-4000-8000-000000000001/a.webp' where user_id = '10000000-0000-4000-8000-000000000001'$$,
  'normal name/currency/avatar UPDATE succeeds with username set'
);
select throws_ok(
  $$update public.profiles set username = 'hacked' where user_id = '10000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'direct UPDATE changing username is blocked by trigger'
);
select throws_ok(
  $$update public.profiles set username_changed_at = now() - interval '100 days' where user_id = '10000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'direct UPDATE changing username_changed_at is blocked by trigger'
);

-- 7. Older client sync_push (no username fields) and malicious sync_push (with username)
--    both preserve username cleanly!
select is(
  jsonb_array_length(
    (public.sync_push(jsonb_build_array(jsonb_build_object(
      'table', 'profiles',
      'row', jsonb_build_object(
        'id', '10000000-0000-4000-8000-000000000001',
        'display_name', 'Alice Sync',
        'base_currency', 'EUR',
        'updated_at', (now() + interval '1 minute')::text,
        'version', 2
      )
    )))->'accepted')
  ),
  1,
  'older client sync_push without username fields is accepted'
);
select is(
  (select username from public.profiles where user_id = '10000000-0000-4000-8000-000000000001'),
  'alice_01',
  'older client sync_push does not erase existing username'
);
select is(
  jsonb_array_length(
    (public.sync_push(jsonb_build_array(jsonb_build_object(
      'table', 'profiles',
      'row', jsonb_build_object(
        'id', '10000000-0000-4000-8000-000000000001',
        'display_name', 'Alice Sync 2',
        'username', 'evil_override',
        'updated_at', (now() + interval '2 minutes')::text,
        'version', 3
      )
    )))->'accepted')
  ),
  1,
  'sync_push strips username field instead of failing normal profile edits'
);
select is(
  (select username from public.profiles where user_id = '10000000-0000-4000-8000-000000000001'),
  'alice_01',
  'malicious sync_push cannot modify username'
);

-- 8. 90-day cooldown via direct RPC call
select is((public.claim_or_change_username('alice_new')->>'error'), 'cooldown', '90-day cooldown enforced on direct RPC');

-- 9. DB-level unique indexes stop both 1/i and 1/l look-alikes even bypassing RPC
select throws_ok(
  $$select set_config('sanchay.username_rpc', 'true', true);
    update public.profiles set username = 'al1ce_01' where user_id = '10000000-0000-4000-8000-000000000002'$$,
  '23505', null, 'unique partial index blocks 1/i look-alike al1ce_01 against alice_01'
);
select set_config('sanchay.username_rpc', 'false', true);

-- Direct 1->l test at DB index level using distinct names ('all_99' vs 'al1_99')
select set_config('sanchay.username_rpc', 'true', true);
update public.profiles set username = 'all_99' where user_id = '10000000-0000-4000-8000-000000000002';
select throws_ok(
  $$update public.profiles set username = 'al1_99' where user_id = '10000000-0000-4000-8000-000000000003'$$,
  '23505', null, 'unique partial index blocks 1/l look-alike al1_99 against all_99'
);
select set_config('sanchay.username_rpc', 'false', true);

-- 10. Claim rate limit (10 attempts/hr; failed attempts MUST stay logged!)
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
delete from public.username_claim_log where caller_user_id = '10000000-0000-4000-8000-000000000002';
insert into public.username_claim_log (caller_user_id, attempted_at)
select '10000000-0000-4000-8000-000000000002', now() from generate_series(1, 10);
select is((public.claim_or_change_username('valid_bob')->>'error'), 'rate_limited', 'claim_or_change_username enforces 10/hr rate limit');

-- 11. Exact-match lookup exposes zero email/user_id/avatar_path + rate limit
select is((public.lookup_username('alice_01')->>'found')::boolean, true, 'exact lookup finds alice_01');
select ok(
  not (public.lookup_username('alice_01') ? 'email')
  and not (public.lookup_username('alice_01') ? 'userId')
  and not (public.lookup_username('alice_01') ? 'user_id')
  and not (public.lookup_username('alice_01') ? 'avatarPath')
  and not (public.lookup_username('alice_01') ? 'avatar_path'),
  'lookup_username never returns email, user_id, or avatar_path'
);
select is((public.lookup_username('alice_')->>'found')::boolean, false, 'partial prefix lookup returns found=false');
insert into public.username_lookup_log (caller_user_id, looked_up_at)
select '10000000-0000-4000-8000-000000000002', now() from generate_series(1, 20);
select is((public.lookup_username('alice_01')->>'error'), 'rate_limited', 'lookup_username enforces 20/hr rate limit');

-- 12. Account deletion preserves active username permanently in username_history
select public.delete_user_data('10000000-0000-4000-8000-000000000001');
select ok(
  exists (select 1 from public.username_history where norm_name = 'aliceol' and norm_alt_i = 'aliceoi'),
  'deleted account active username is permanently reserved in username_history'
);
delete from public.username_claim_log where caller_user_id = '10000000-0000-4000-8000-000000000002';
select is((public.claim_or_change_username('alice_01')->>'error'), 'not_available', 'another user cannot claim deleted user handle');

-- 13. Admin override uses JWT app_metadata.role='admin' (can assign reserved to self) + audit row
select throws_ok(
  $$select public.admin_assign_username('10000000-0000-4000-8000-000000000002', 'sanchay', 'non admin attempt')$$,
  '42501', null, 'non-admin cannot invoke admin_assign_username'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated","app_metadata":{"role":"admin"}}', true);
select is(
  (public.admin_assign_username('10000000-0000-4000-8000-000000000003', 'sanchay', 'Official brand account')->>'ok')::boolean,
  true,
  'admin can assign reserved username to own account via JWT app_metadata.role'
);
select ok(
  exists (
    select 1 from public.username_admin_audit
    where actor_user_id = '10000000-0000-4000-8000-000000000003'
      and target_user_id = '10000000-0000-4000-8000-000000000003'
      and new_username = 'sanchay'
  ),
  'admin override writes audit row'
);
select throws_ok(
  $$select public.admin_assign_username('10000000-0000-4000-8000-000000000002', 'sanchay', 'duplicate test')$$,
  '23505', null, 'admin override still enforces uniqueness'
);

select * from finish();
rollback;
