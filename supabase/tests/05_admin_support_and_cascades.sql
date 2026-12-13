-- ============================================================================
-- Sanchay: pgTAP Tests for FK Restoration, Self-Transfer Cleanup, Support
-- Ticket Hardening, Ban Appeals RPC, and Atomic Welcome Email Claim
-- ============================================================================

begin;
select plan(12);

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
  '42501',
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
update public.support_tickets set status = 'resolved' where id = 'e2222222-2222-2222-2222-222222222222';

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
select set_config('request.jwt.claim.sub', 'cccc2222-2222-2222-2222-222222222222', true);
select is(
  public.is_current_user_banned() and ((public.get_admin_user_stats()->>'banned')::int >= 1),
  true,
  '12. Banned user detected by is_current_user_banned() and counted by get_admin_user_stats()'
);

select * from finish();
rollback;
