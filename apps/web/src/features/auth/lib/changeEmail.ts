/**
 * features/auth/lib/changeEmail.ts
 *
 * Client helpers for the flagged 365-day email change flow.
 * `VITE_ENABLE_CHANGE_EMAIL` defaults to OFF until the migration,
 * `auth-email-hook` update, and dashboard settings are deployed.
 */

import type { User } from '@supabase/supabase-js'
import { isNativePlatform } from '../../../lib/platform'

export const DEFAULT_WEB_APP_URL = 'https://sanchay.mritunjaylive.in'

export function isChangeEmailEnabled(): boolean {
  return import.meta.env['VITE_ENABLE_CHANGE_EMAIL'] === 'true'
}

/**
 * Always returns a web callback URL (never `sanchay://`) so email-change links
 * work whether opened on Android, desktop, or another device.
 */
export function getEmailChangeRedirectUrl(): string {
  if (isNativePlatform()) {
    const base = String(import.meta.env['VITE_APP_URL'] || DEFAULT_WEB_APP_URL)
      .trim()
      .replace(/\/+$/, '')
    return `${base}/auth/callback?type=email_change`
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/auth/callback?type=email_change`
  }
  return `${DEFAULT_WEB_APP_URL}/auth/callback?type=email_change`
}

export function userHasEmailPassword(user: User | null | undefined): boolean {
  if (!user) return false
  const providers = user.app_metadata?.['providers']
  if (Array.isArray(providers) && providers.includes('email')) return true
  return Boolean(user.identities?.some((i) => i.provider === 'email'))
}

export interface EmailChangeEligibility {
  eligible: boolean
  lastChangedAt: string | null
  nextEligibleAt: string | null
  hasOverride: boolean
}

export type RequestEmailChangeResult =
  | { ok: true; newEmail: string }
  | {
      ok: false
      error:
        | 'disabled'
        | 'offline'
        | 'unauthorized'
        | 'no_password'
        | 'invalid_email'
        | 'same_email'
        | 'wrong_password'
        | 'cooldown'
        | 'unknown'
      nextEligibleAt?: string | null
      message?: string | undefined
    }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function extractEligibleDate(message: string): string | null {
  const match = message.match(/(\d{4}-\d{2}-\d{2})/)
  return match?.[1] ?? null
}

export async function fetchEmailChangeEligibility(): Promise<EmailChangeEligibility | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null
  try {
    const { supabase } = await import('../../../lib/supabase')
    const { data, error } = await supabase.rpc('get_email_change_eligibility')
    if (error || !data) return null
    const res = data as Partial<EmailChangeEligibility>
    return {
      eligible: Boolean(res.eligible),
      lastChangedAt: typeof res.lastChangedAt === 'string' ? res.lastChangedAt : null,
      nextEligibleAt: typeof res.nextEligibleAt === 'string' ? res.nextEligibleAt : null,
      hasOverride: Boolean(res.hasOverride),
    }
  } catch {
    return null
  }
}

export async function requestEmailChange(params: {
  user: User | null | undefined
  newEmail: string
  currentPassword: string
}): Promise<RequestEmailChangeResult> {
  if (!isChangeEmailEnabled()) {
    return { ok: false, error: 'disabled' }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'offline' }
  }
  const { user } = params
  if (!user?.id || !user.email) {
    return { ok: false, error: 'unauthorized' }
  }
  if (!userHasEmailPassword(user)) {
    return { ok: false, error: 'no_password' }
  }

  const trimmedNew = params.newEmail.trim().toLowerCase()
  if (!EMAIL_RE.test(trimmedNew)) {
    return { ok: false, error: 'invalid_email' }
  }
  if (trimmedNew === user.email.trim().toLowerCase()) {
    return { ok: false, error: 'same_email' }
  }
  if (!params.currentPassword) {
    return { ok: false, error: 'wrong_password' }
  }

  try {
    const { supabase } = await import('../../../lib/supabase')

    // Re-authenticate with the current password before initiating the change.
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: params.currentPassword,
    })
    if (signInError) {
      return { ok: false, error: 'wrong_password' }
    }

    // Pre-check server eligibility BEFORE updateUser so the user always sees
    // the exact next eligible date even though GoTrue masks trigger errors as
    // a generic "Database error updating user" (HTTP 500).
    const preCheck = await fetchEmailChangeEligibility()
    if (preCheck && !preCheck.eligible) {
      return {
        ok: false,
        error: 'cooldown',
        nextEligibleAt: preCheck.nextEligibleAt,
      }
    }

    const { error: updateError } = await supabase.auth.updateUser(
      { email: trimmedNew },
      { emailRedirectTo: getEmailChangeRedirectUrl() },
    )
    if (updateError) {
      const msg = String(updateError.message ?? '')
      if (/email_change_limit|365 days/i.test(msg)) {
        return {
          ok: false,
          error: 'cooldown',
          nextEligibleAt: extractEligibleDate(msg),
          message: msg,
        }
      }
      // Supabase Auth commonly replaces Postgres trigger exceptions on auth.users
      // with generic messages (e.g. "Database error updating user"). Re-check
      // eligibility RPC so the real cooldown date still reaches the app.
      const status = (updateError as { status?: number }).status
      if (status === 500 || /database error|error updating user/i.test(msg)) {
        const postCheck = await fetchEmailChangeEligibility()
        if (postCheck && !postCheck.eligible) {
          return {
            ok: false,
            error: 'cooldown',
            nextEligibleAt: postCheck.nextEligibleAt,
            message: msg,
          }
        }
      }
      return { ok: false, error: 'unknown', message: msg }
    }

    return { ok: true, newEmail: trimmedNew }
  } catch (err: unknown) {
    return {
      ok: false,
      error: 'unknown',
      message: err instanceof Error ? err.message : undefined,
    }
  }
}
