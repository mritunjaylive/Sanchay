/**
 * supabase/functions/auth-email-hook/emailChange.ts
 *
 * Pure routing helpers for Supabase Send Email Hook `email_change` and
 * `email_changed_notification` payloads. Extracted with zero runtime-specific
 * imports so both Deno tests (`index_test.ts`) and Vitest can verify the exact
 * inverted token mapping documented by Supabase.
 */

export interface SendEmailHookUser {
  id?: string
  email?: string
  new_email?: string
  email_new?: string
  user_metadata?: Record<string, unknown>
}

export interface SendEmailHookEmailData {
  token?: string
  token_new?: string
  token_hash?: string
  token_hash_new?: string
  redirect_to?: string
  email_action_type?: string
  site_url?: string
  old_email?: string
}

export interface SendEmailHookPayload {
  user?: SendEmailHookUser
  email_data?: SendEmailHookEmailData
}

export type PlannedHookEmail =
  | {
      kind: 'email_changed_notification'
      toEmail: string
      newEmail: string | null
      subject: string
    }
  | {
      kind: 'email_change_current'
      toEmail: string
      tokenHash: string
      token: string | null
      subject: string
    }
  | {
      kind: 'email_change_new'
      toEmail: string
      tokenHash: string
      token: string | null
      subject: string
    }
  | {
      kind: 'standard'
      toEmail: string
      tokenHash: string
      actionType: string
    }

export type HookPlanResult =
  | { ok: true; emails: PlannedHookEmail[] }
  | { ok: false; error: string }

/**
 * Resolves the exact list of outbound emails to send for a Send Email Hook
 * payload.
 *
 * Key Supabase invariants:
 * - `email_changed_notification` has NO `token_hash` and MUST be checked first;
 *   it goes to `email_data.old_email`.
 * - For `email_change` with Secure Email Change ON (both token pairs present):
 *   the token hash fields are INVERTED for backwards compatibility:
 *   - current email (`user.email`) receives `token` + `token_hash_new`
 *   - new email (`user.new_email || user.email_new`) receives `token_new` + `token_hash`
 */
export function buildHookEmailPlan(payload: SendEmailHookPayload): HookPlanResult {
  const emailData = payload.email_data
  const actionType = emailData?.email_action_type?.trim() ?? ''
  if (!actionType) {
    return { ok: false, error: 'Missing email_action_type' }
  }

  // 1. Handle built-in "Email address changed" security notification BEFORE
  //    checking token_hash (this event carries no token fields).
  if (actionType === 'email_changed_notification') {
    const oldEmail = emailData?.old_email?.trim() ?? ''
    if (!oldEmail) {
      return { ok: false, error: 'Missing email_data.old_email for email_changed_notification' }
    }
    const newEmail =
      payload.user?.email?.trim() ||
      payload.user?.new_email?.trim() ||
      payload.user?.email_new?.trim() ||
      null
    return {
      ok: true,
      emails: [
        {
          kind: 'email_changed_notification',
          toEmail: oldEmail,
          newEmail,
          subject: 'Your Sanchay email address was changed',
        },
      ],
    }
  }

  // 2. Handle Secure Email Change (dual confirmation) and single-confirm fallback.
  if (actionType === 'email_change') {
    const currentEmail = payload.user?.email?.trim() ?? ''
    const newEmail =
      payload.user?.new_email?.trim() ||
      payload.user?.email_new?.trim() ||
      ''
    const token = emailData?.token?.trim() ?? ''
    const tokenNew = emailData?.token_new?.trim() ?? ''
    const tokenHash = emailData?.token_hash?.trim() ?? ''
    const tokenHashNew = emailData?.token_hash_new?.trim() ?? ''

    // Secure Email Change ON: both pairs exist -> send TWO emails with inverted hashes.
    if (tokenHashNew && tokenHash && currentEmail && newEmail) {
      return {
        ok: true,
        emails: [
          {
            kind: 'email_change_current',
            toEmail: currentEmail,
            tokenHash: tokenHashNew,
            token: token || null,
            subject: 'Confirm your Sanchay email change (current address)',
          },
          {
            kind: 'email_change_new',
            toEmail: newEmail,
            tokenHash,
            token: tokenNew || null,
            subject: 'Confirm your new Sanchay email address',
          },
        ],
      }
    }

    // Secure Email Change OFF (single confirmation) -> send one email to the target address.
    const singleTarget = newEmail || currentEmail
    const singleHash = tokenHash || tokenHashNew
    if (!singleTarget || !singleHash) {
      return { ok: false, error: 'Malformed email_change payload' }
    }
    return {
      ok: true,
      emails: [
        {
          kind: 'email_change_new',
          toEmail: singleTarget,
          tokenHash: singleHash,
          token: tokenNew || token || null,
          subject: 'Confirm your new Sanchay email address',
        },
      ],
    }
  }

  // 3. Standard auth emails (signup, recovery, magiclink, etc.) require email + token_hash.
  const email = payload.user?.email?.trim() ?? ''
  const tokenHash = emailData?.token_hash?.trim() ?? ''
  if (!email || !tokenHash) {
    return { ok: false, error: 'Malformed hook payload' }
  }
  return {
    ok: true,
    emails: [
      {
        kind: 'standard',
        toEmail: email,
        tokenHash,
        actionType,
      },
    ],
  }
}
