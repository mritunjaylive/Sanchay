import { assertEquals } from 'jsr:@std/assert@1'
import { buildHookEmailPlan } from './emailChange.ts'

Deno.test('email_changed_notification runs before token_hash check and targets old_email', () => {
  const plan = buildHookEmailPlan({
    user: { email: 'new@example.com' },
    email_data: {
      email_action_type: 'email_changed_notification',
      old_email: 'old@example.com',
    },
  })
  assertEquals(plan.ok, true)
  if (!plan.ok) return
  assertEquals(plan.emails.length, 1)
  assertEquals(plan.emails[0], {
    kind: 'email_changed_notification',
    toEmail: 'old@example.com',
    newEmail: 'new@example.com',
    subject: 'Your Sanchay email address was changed',
  })
})

Deno.test('email_changed_notification rejects missing old_email', () => {
  const plan = buildHookEmailPlan({
    user: { email: 'new@example.com' },
    email_data: { email_action_type: 'email_changed_notification' },
  })
  assertEquals(plan.ok, false)
})

Deno.test('email_change with Secure Email Change ON sends two emails with inverted token_hash mapping', () => {
  const plan = buildHookEmailPlan({
    user: {
      email: 'current@example.com',
      new_email: 'next@example.com',
    },
    email_data: {
      email_action_type: 'email_change',
      token: '111111',
      token_new: '222222',
      token_hash: 'hash_for_new_email',
      token_hash_new: 'hash_for_current_email',
    },
  })
  assertEquals(plan.ok, true)
  if (!plan.ok) return
  assertEquals(plan.emails.length, 2)
  assertEquals(plan.emails[0], {
    kind: 'email_change_current',
    toEmail: 'current@example.com',
    token: '111111',
    tokenHash: 'hash_for_current_email',
    subject: 'Confirm your Sanchay email change (current address)',
  })
  assertEquals(plan.emails[1], {
    kind: 'email_change_new',
    toEmail: 'next@example.com',
    token: '222222',
    tokenHash: 'hash_for_new_email',
    subject: 'Confirm your new Sanchay email address',
  })
})

Deno.test('email_change falls back to user.email_new when user.new_email is absent', () => {
  const plan = buildHookEmailPlan({
    user: {
      email: 'current@example.com',
      email_new: 'fallback@example.com',
    },
    email_data: {
      email_action_type: 'email_change',
      token: '111111',
      token_new: '222222',
      token_hash: 'hash_for_new_email',
      token_hash_new: 'hash_for_current_email',
    },
  })
  assertEquals(plan.ok, true)
  if (!plan.ok) return
  assertEquals(plan.emails.length, 2)
  assertEquals(plan.emails[1]?.toEmail, 'fallback@example.com')
})

Deno.test('email_change with single confirmation sends one email to the new address', () => {
  const plan = buildHookEmailPlan({
    user: {
      email: 'current@example.com',
      new_email: 'onlynew@example.com',
    },
    email_data: {
      email_action_type: 'email_change',
      token: '333333',
      token_hash: 'single_hash',
    },
  })
  assertEquals(plan.ok, true)
  if (!plan.ok) return
  assertEquals(plan.emails.length, 1)
  assertEquals(plan.emails[0]?.kind, 'email_change_new')
  assertEquals(plan.emails[0]?.toEmail, 'onlynew@example.com')
})

Deno.test('standard auth email requires user.email and token_hash', () => {
  const missing = buildHookEmailPlan({
    user: { email: 'user@example.com' },
    email_data: { email_action_type: 'recovery' },
  })
  assertEquals(missing.ok, false)

  const ok = buildHookEmailPlan({
    user: { email: 'user@example.com' },
    email_data: { email_action_type: 'recovery', token_hash: 'rec_hash' },
  })
  assertEquals(ok.ok, true)
})
