import type { Session, SupabaseClient } from '@supabase/supabase-js'

const dispatchedUsers = new Set<string>()
const MAX_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000
const STORAGE_KEY_PREFIX = 'sanchay_welcome_sent_'

function hasLocalLock(userId: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY_PREFIX + userId) === '1'
  } catch {
    return false
  }
}

function setLocalLock(userId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_PREFIX + userId, '1')
    }
  } catch {
    // ignore storage errors
  }
}

function clearLocalLock(userId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY_PREFIX + userId)
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Invokes `send-welcome-email` at most once after an account has a verified email.
 * Skips silently when offline, unverified, already stamped in `user_metadata`,
 * or when an older pre-existing account signs in (>24h old unless coming directly
 * from the email verification callback).
 */
export async function maybeSendWelcomeEmail(
  supabase: Pick<SupabaseClient, 'functions'>,
  session: Session | null | undefined,
  options: { fromVerificationCallback?: boolean } = {},
): Promise<boolean> {
  const user = session?.user
  if (!user?.id || !user.email) return false
  if (!user.email_confirmed_at) return false
  if (user.user_metadata?.['welcome_email_sent_at']) return false
  if (dispatchedUsers.has(user.id) || hasLocalLock(user.id)) return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false

  if (!options.fromVerificationCallback && user.created_at) {
    const ageMs = Date.now() - Date.parse(user.created_at)
    if (Number.isFinite(ageMs) && ageMs > MAX_ACCOUNT_AGE_MS) {
      return false
    }
  }

  dispatchedUsers.add(user.id)
  setLocalLock(user.id)
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const { error } = await supabase.functions.invoke('send-welcome-email', {
      body: { origin },
    })
    if (error) {
      dispatchedUsers.delete(user.id)
      clearLocalLock(user.id)
      return false
    }
    return true
  } catch {
    dispatchedUsers.delete(user.id)
    clearLocalLock(user.id)
    return false
  }
}

export function __resetWelcomeEmailDispatchForTests(): void {
  dispatchedUsers.clear()
  try {
    if (typeof localStorage !== 'undefined') {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(STORAGE_KEY_PREFIX))
        .forEach((k) => localStorage.removeItem(k))
    }
  } catch {
    // ignore storage errors
  }
}