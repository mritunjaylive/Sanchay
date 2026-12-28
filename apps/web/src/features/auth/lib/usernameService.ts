/**
 * features/auth/lib/usernameService.ts
 *
 * Client wrappers for server-enforced username operations:
 * - `claimOrChangeUsername()` calls `public.claim_or_change_username` RPC and
 *   persists the returned username into Dexie + authStore without queueing an
 *   outbox push.
 * - `lookupUsername()` calls the `lookup-username` Edge Function (which invokes
 *   `public.lookup_username` AS the signed-in user and mints a short-lived
 *   signed avatar URL only when matched).
 */

import { profileRepo } from '../../../db/repositories/profileRepo'
import { useAuthStore } from '../stores/authStore'

async function getSupabaseClient() {
  const mod = await import('../../../lib/supabase')
  return mod.supabase
}

export type ClaimUsernameErrorCode =
  | 'offline'
  | 'unauthorized'
  | 'invalid_format'
  | 'not_available'
  | 'cooldown'
  | 'rate_limited'
  | 'profile_not_found'
  | 'unknown'

export type ClaimUsernameResult =
  | {
      ok: true
      username: string
      usernameChangedAt: string | null
      nextEligibleAt: string | null
    }
  | {
      ok: false
      error: ClaimUsernameErrorCode
      nextEligibleAt?: string | null
    }

export type LookupUsernameResult =
  | {
      ok: true
      found: false
    }
  | {
      ok: true
      found: true
      username: string
      displayName: string | null
      avatarUrl: string | null
      avatarUpdatedAt: string | null
    }
  | {
      ok: false
      error: 'offline' | 'unauthorized' | 'rate_limited' | 'unknown'
    }

export async function claimOrChangeUsername(rawUsername: string): Promise<ClaimUsernameResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'offline' }
  }

  const userId = useAuthStore.getState().session?.user?.id
  if (!userId) {
    return { ok: false, error: 'unauthorized' }
  }

  try {
    const supabase = await getSupabaseClient()
    const { data, error } = await supabase.rpc('claim_or_change_username', {
      p_username: rawUsername,
    })

    if (error) {
      const code = String(error.code ?? '')
      if (code === '42501') return { ok: false, error: 'unauthorized' }
      return { ok: false, error: 'unknown' }
    }

    const res = (data ?? {}) as {
      ok?: boolean
      error?: string
      username?: string
      usernameChangedAt?: string | null
      nextEligibleAt?: string | null
    }

    if (!res.ok || !res.username) {
      const errCode = res.error
      if (
        errCode === 'invalid_format' ||
        errCode === 'not_available' ||
        errCode === 'cooldown' ||
        errCode === 'rate_limited' ||
        errCode === 'profile_not_found'
      ) {
        return {
          ok: false,
          error: errCode,
          nextEligibleAt: res.nextEligibleAt ?? null,
        }
      }
      return { ok: false, error: 'unknown' }
    }

    const updated = await profileRepo.updateUsernameLocal(
      userId,
      res.username,
      res.usernameChangedAt ?? null,
    )
    if (updated) {
      useAuthStore.getState().setProfile(updated)
    } else {
      const current = useAuthStore.getState().profile
      if (current) {
        useAuthStore.getState().setProfile({
          ...current,
          username: res.username,
          usernameChangedAt: res.usernameChangedAt ?? null,
        })
      }
    }

    return {
      ok: true,
      username: res.username,
      usernameChangedAt: res.usernameChangedAt ?? null,
      nextEligibleAt: res.nextEligibleAt ?? null,
    }
  } catch {
    return { ok: false, error: 'unknown' }
  }
}

export async function lookupUsername(rawUsername: string): Promise<LookupUsernameResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'offline' }
  }

  try {
    const supabase = await getSupabaseClient()
    const { data, error } = await supabase.functions.invoke('lookup-username', {
      body: { username: rawUsername },
    })

    if (error) {
      const msg = String(error.message ?? '').toLowerCase()
      const status = (error as { context?: { status?: number } }).context?.status
      if (status === 429 || msg.includes('429') || msg.includes('rate')) {
        return { ok: false, error: 'rate_limited' }
      }
      if (status === 401 || msg.includes('401') || msg.includes('unauthorized')) {
        return { ok: false, error: 'unauthorized' }
      }
      return { ok: false, error: 'unknown' }
    }

    const res = (data ?? {}) as {
      ok?: boolean
      found?: boolean
      error?: string
      username?: string
      displayName?: string | null
      avatarUrl?: string | null
      avatarUpdatedAt?: string | null
    }

    if (res.ok === false) {
      if (res.error === 'rate_limited' || res.error === 'unauthorized') {
        return { ok: false, error: res.error }
      }
      return { ok: false, error: 'unknown' }
    }

    if (!res.found || !res.username) {
      return { ok: true, found: false }
    }

    return {
      ok: true,
      found: true,
      username: res.username,
      displayName: res.displayName ?? null,
      avatarUrl: res.avatarUrl ?? null,
      avatarUpdatedAt: res.avatarUpdatedAt ?? null,
    }
  } catch {
    return { ok: false, error: 'unknown' }
  }
}
