-- ============================================================================
-- Sanchay: pgTAP Tests for FK Restoration, Self-Transfer Cleanup, Support
-- Ticket Hardening, Ban Appeals RPC, and Atomic Welcome Email Claim
-- ============================================================================

begin;
select plan(22);

insert into auth.users (id, email, banned_until)
values
  ('cccc1111-1111-1111-1111-111111111111', 'alice_sec@sanchay.local', null),
  ('cccc2222-2222-2222-2222-222222222222', 'banned_sec@sanchay.local', now() + interval '30 days')
on conflict (id) do nothing;

-- 1. Restoring internal FKs ensures deleting a referenced account does NOT silently cascade-delete transactions
insert into public.accounts (id, user_id, name, kind, currency, opening_balance_minor, opening_date, created_at, updated_at)
values (
  'd1111111-1111-1111-1111-111111111111',
  'cccc1111-1111-1111-1111-111111111111',
  'Primary Bank',
  'bank',
  'INR',
  0,
  '2026-01-01',
  now(),
  now()
) on conflict (id) do nothing;

insert into public.transactions (id, user_id, type, account_id, amount_minor, base_amount_minor, occurred_on, created_at, updated_at)
values (
  'd2222222-2222-2222-2222-222222222222',
  'cccc1111-1111-1111-1111-111111111111',
  'expense',
  'd1111111-1111-1111-1111-111111111111',
  1000,
  1000,
  '2026-02-01',
  now(),
  now()
) on conflict (id) do nothing;

select throws_ok(
  $$delete from public.accounts where id = 'd1111111-1111-1111-1111-111111111111'$$,
  '23503',
  null,
  '1. Deleting referenced account is blocked by NO ACTION FK (never silently cascades)'
);

-- 2. Self-transfer constraint rejects account_id = to_account_id
select throws_ok(
  $$insert into public.transactions (id, user_id, type, account_id, to_account_id, amount_minor, to_amount_minor, base_amount_minor, occurred_on, created_at, updated_at)
    values ('d3333333-3333-3333-3333-333333333333', 'cccc1111-1111-1111-1111-111111111111', 'transfer', 'd1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 500, 500, 500, '2026-02-01', now(), now())$$,
  '23514',
  null,
  '2. transfer_shape rejects self-transfer rows'
);

-- 3-6. Switch to authenticated Alice to verify support_tickets RLS & trigger hardening
reset role;
select set_config('request.jwt.claim.sub', 'cccc1111-1111-1111-1111-111111111111', true);
set local role authenticated;

select throws_ok(
  $$insert into public.support_tickets (user_id, email, type, subject, message, status, admin_reply)
    values ('cccc1111-1111-1111-1111-111111111111', 'alice_sec@sanchay.local', 'help', 'Spoof', 'Body', 'resolved', 'Fake reply')$$,
  'P0001',
  null,
  '3. Authenticated user cannot forge status=resolved or admin_reply on insert'
);

select throws_ok(
  $$insert into public.support_tickets (user_id, email, type, subject, message, status)
    values ('cccc1111-1111-1111-1111-111111111111', 'other@sanchay.local', 'help', 'Spoof email', 'Body', 'open')$$,
  'P0001',
  null,
  '4. Authenticated user cannot forge another user email on insert'
);

select throws_ok(
  $$insert into public.support_tickets (user_id, email, type, subject, message, status)
    values ('cccc1111-1111-1111-1111-111111111111', 'alice_sec@sanchay.local', 'help', 'Oversized', repeat('a', 4001), 'open')$$,
  '23514',
  null,
  '5. Oversized support ticket message (>4000 chars) is rejected'
);

insert into public.support_tickets (id, user_id, email, type, subject, message, status)
values (
  'e1111111-1111-1111-1111-111111111111',
  'cccc1111-1111-1111-1111-111111111111',
  'alice_sec@sanchay.local',
  'help',
  'Sync Help',
  'Need help syncing',
  'open'
);

select is(
  (select status from public.support_tickets where id = 'e1111111-1111-1111-1111-111111111111'),
  'open',
  '6. Valid support ticket created cleanly'
);

-- 7. Atomic comment RPC + closing ticket blocks further user comments
select lives_ok(
  $$select public.add_ticket_comment_atomic('e1111111-1111-1111-1111-111111111111', 'Follow-up detail', 'closed')$$,
  '7. User can post comment and close own ticket atomically'
);

select throws_ok(
  $$select public.add_ticket_comment_atomic('e1111111-1111-1111-1111-111111111111', 'After close', null)$$,
  'P0001',
  null,
  '8. Closed ticket rejects new user comments'
);

-- 9. Switch back to superuser/service_role semantics to verify ban appeal RPC & welcome lock
reset role;

select is(
  (public.submit_ban_appeal_by_email('nobody@sanchay.local', 'Please unban me', '127.0.0.1')->>'accepted')::boolean,
  true,
  '9. submit_ban_appeal_by_email returns generic accepted without leaking user existence'
);

select is(
  public.claim_welcome_email_dispatch('cccc1111-1111-1111-1111-111111111111')
  and not public.claim_welcome_email_dispatch('cccc1111-1111-1111-1111-111111111111'),
  true,
  '10. claim_welcome_email_dispatch claims atomically at most once'
);

-- 11. User replying to a resolved ticket automatically reopens it to open
reset role;
select set_config('request.jwt.claim.sub', 'cccc1111-1111-1111-1111-111111111111', true);
set local role authenticated;

insert into public.support_tickets (id, user_id, email, type, subject, message, status)
values (
  'e2222222-2222-2222-2222-222222222222',
  'cccc1111-1111-1111-1111-111111111111',
  'alice_sec@sanchay.local',
  'help',
  'Resolved Issue',
  'Initial msg',
  'open'
);

reset role;
SET LOCAL request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}';
update public.support_tickets set status = 'resolved' where id = 'e2222222-2222-2222-2222-222222222222';

-- Switch JWT claims cleanly back to normal user Alice before testing user-reply reopen
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"cccc1111-1111-1111-1111-111111111111"}', true);
select set_config('request.jwt.claim.sub', 'cccc1111-1111-1111-1111-111111111111', true);
set local role authenticated;
select public.add_ticket_comment_atomic('e2222222-2222-2222-2222-222222222222', 'Still broken', null);

select is(
  (select status from public.support_tickets where id = 'e2222222-2222-2222-2222-222222222222'),
  'open',
  '11. User reply on resolved ticket reopens ticket to open'
);

-- 12. get_admin_user_stats() & is_current_user_banned()
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"cccc2222-2222-2222-2222-222222222222"}', true);
select set_config('request.jwt.claim.sub', 'cccc2222-2222-2222-2222-222222222222', true);
select is(
  public.is_current_user_banned() and ((public.get_admin_user_stats()->>'banned')::int >= 1),
  true,
  '12. Banned user detected by is_current_user_banned() and counted by get_admin_user_stats()'
);

-- 13-18. Complete ban enforcement: banned user blocked from direct tables, storage, and non-sync RPCs
reset role;
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.sub', '', true);

insert into public.accounts (id, user_id, name, kind, currency, opening_balance_minor, opening_date, created_at, updated_at)
values (
  'd4444444-4444-4444-4444-444444444444',
  'cccc2222-2222-2222-2222-222222222222',
  'Banned User Account',
  'bank',
  'INR',
  0,
  '2026-01-01',
  now(),
  now()
) on conflict (id) do nothing;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.support_tickets (id, user_id, email, type, subject, message, status)
values (
  'e3333333-3333-3333-3333-333333333333',
  'cccc2222-2222-2222-2222-222222222222',
  'banned_sec@sanchay.local',
  'help',
  'Prior Ticket',
  'Opened before ban',
  'open'
) on conflict (id) do nothing;
select set_config('request.jwt.claims', '', true);

insert into storage.objects (id, bucket_id, name, owner, metadata)
values (
  'f1111111-1111-1111-1111-111111111111',
  'receipts',
  'cccc2222-2222-2222-2222-222222222222/receipt.webp',
  'cccc2222-2222-2222-2222-222222222222',
  '{"size": 1024, "mimetype": "image/webp"}'::jsonb
) on conflict (id) do nothing;

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"cccc2222-2222-2222-2222-222222222222"}', true);
select set_config('request.jwt.claim.sub', 'cccc2222-2222-2222-2222-222222222222', true);
set local role authenticated;

select is(
  (select count(*)::int from public.accounts where user_id = 'cccc2222-2222-2222-2222-222222222222'),
  0,
  '13. Banned user cannot read own rows directly from application tables'
);

select is(
  (select count(*)::int from storage.objects where bucket_id = 'receipts' and name like 'cccc2222-2222-2222-2222-222222222222/%'),
  0,
  '14. Banned user cannot read own receipt objects from storage.objects'
);

select throws_ok(
  $$insert into storage.objects (id, bucket_id, name, owner, metadata)
    values (gen_random_uuid(), 'receipts', 'cccc2222-2222-2222-2222-222222222222/new.webp', 'cccc2222-2222-2222-2222-222222222222', '{"size": 1024, "mimetype": "image/webp"}'::jsonb)$$,
  '42501',
  null,
  '15. Banned user cannot upload receipt objects to storage.objects'
);

select throws_ok(
  $$insert into public.support_tickets (user_id, email, type, subject, message, status)
    values ('cccc2222-2222-2222-2222-222222222222', 'banned_sec@sanchay.local', 'help', 'Direct insert', 'Body', 'open')$$,
  '42501',
  null,
  '16. Banned user cannot directly insert help tickets via RLS'
);

select throws_ok(
  $$select public.check_attachment_quota(1024)$$,
  '42501',
  'Account is suspended',
  '17. Banned user rejected by check_attachment_quota RPC'
);

select throws_ok(
  $$select public.add_ticket_comment_atomic('e3333333-3333-3333-3333-333333333333', 'Still banned', null)$$,
  '42501',
  'Account is suspended',
  '18. Banned user rejected by add_ticket_comment_atomic RPC'
);

-- 19. Ban appeal exception via service_role still works for banned users
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.sub', '', true);

create temp table _ban_appeal_res as
select public.submit_ban_appeal_by_email('banned_sec@sanchay.local', 'Please unban my account', '127.0.0.2') as res;

select is(
  (select (res->>'accepted')::boolean from _ban_appeal_res)
  and exists(
    select 1 from public.support_tickets
    where user_id = 'cccc2222-2222-2222-2222-222222222222' and type = 'ban_appeal'
  ),
  true,
  '19. submit_ban_appeal_by_email continues to work for banned users via service_role'
);

-- 20. Server-side admin search & filter RPC returns matching banned user and accurate total_count
select is(
  exists(
    select 1
    from public.list_admin_users('banned_sec', 'banned', 1, 50)
    where id = 'cccc2222-2222-2222-2222-222222222222'
      and is_banned = true
      and total_count >= 1
  ),
  true,
  '20. list_admin_users filters and searches users server-side with accurate total_count'
);

-- 21-22. Ticket RLS isolation: regular user cannot read another user's ticket or comments;
--        admin user sees all tickets unscoped, and only own tickets when scoped by user_id
insert into auth.users (id, email, banned_until)
values
  ('cccc3333-3333-3333-3333-333333333333', 'bob_sec@sanchay.local', null),
  ('cccc4444-4444-4444-4444-444444444444', 'admin_sec@sanchay.local', null)
on conflict (id) do nothing;

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"cccc3333-3333-3333-3333-333333333333"}', true);
select set_config('request.jwt.claim.sub', 'cccc3333-3333-3333-3333-333333333333', true);
set local role authenticated;

select is(
  (select count(*)::int from public.support_tickets where user_id = 'cccc1111-1111-1111-1111-111111111111')
  + (select count(*)::int from public.support_ticket_comments where ticket_id in ('e1111111-1111-1111-1111-111111111111', 'e2222222-2222-2222-2222-222222222222')),
  0,
  '21. Regular user Bob cannot SELECT Alice support tickets or comments via RLS'
);

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"cccc4444-4444-4444-4444-444444444444","app_metadata":{"role":"admin"}}', true);
select set_config('request.jwt.claim.sub', 'cccc4444-4444-4444-4444-444444444444', true);
set local role authenticated;

select is(
  (select count(*)::int from public.support_tickets) >= 2
  and (select count(*)::int from public.support_tickets where user_id = 'cccc4444-4444-4444-4444-444444444444') = 0,
  true,
  '22. Admin sees all tickets unscoped (/admin) and zero other-user tickets when scoped to auth.uid()'
);

select * from finish();
rollback;
