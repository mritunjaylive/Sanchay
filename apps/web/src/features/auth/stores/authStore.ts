/**
 * features/auth/stores/authStore.ts
 *
 * P0-A: Auth reliability fixes
 * - initialize() always registers onAuthStateChange (idempotent guard)
 * - Detects auth params in URL to avoid skipping supabase import
 * - signIn() synchronously sets session, clears offline session, hydrates profile
 * - isSubmitting flag separate from isLoading
 * - resendConfirmation() helper
 * - Typed error codes for SignInScreen to map to translations
 * - signInOffline only available in non-prod
 * - signOut safety (no data wipe if outbox has pending rows)
 *
 * P0-B: Profile hydration
 * - hydrationStatus: 'idle' | 'loading' | 'ready'
 * - hydrateProfile(userId) — local → remote single fetch → pullOnce → new user
 * - Per-user localStorage onboarded hint (sanchay_onboarded_<userId>)
 * - Dexie liveQuery subscription keeps store.profile in sync with local DB
 */

import { create } from 'zustand'
import { db } from '../../../db/db'
import type { Session, AuthError } from '@supabase/supabase-js'
import type { Profile } from '@sanchay/shared'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { maybeSendWelcomeEmail } from '../lib/welcomeEmail'
import { extractUserFullName } from '../lib/userDisplayName'
import { isNativePlatform } from '../../../lib/platform'

function getAuthRedirectUrl(path: string): string {
  if (isNativePlatform()) {
    return `sanchay://${path.replace(/^\/+/, '')}`
  }
  return `${window.location.origin}${path}`
}

// Module-level guard so React StrictMode double-invoke can't register two listeners
let _listenerRegistered = false
let _unsubscribe: (() => void) | null = null
let _liveQueryUnsubscribe: (() => void) | null = null
let _suppressAutoLogin = false
let _validateInFlight: Promise<{ valid: boolean; offline?: boolean; reason?: string }> | null = null

export function setSuppressAutoLogin(suppress: boolean): void {
  _suppressAutoLogin = suppress
}

export type EnsureLocalUserResult =
  | 'same_user'
  | 'switched'
  | 'blocked_unsynced'
  | 'cancelled'

export async function hasLocalOwner(): Promise<boolean> {
  const lastUserId =
    typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_USER_STORAGE_KEY) : null
  if (lastUserId) return true
  const [existingProfile, existingAccount, existingTx] = await Promise.all([
    db.profiles.toCollection().first(),
    db.accounts.toCollection().first(),
    db.transactions.toCollection().first(),
  ])
  return Boolean(existingProfile?.userId || existingAccount?.userId || existingTx?.userId)
}

export interface EnsureLocalUserOptions {
  /** Ask the user for confirmation before wiping local cache to switch accounts. */
  promptBeforeSwitch?: boolean
  /** Avoid blocking startup when a PIN lock screen is active or still initializing. */
  deferWhenLocked?: boolean
}

const LAST_USER_STORAGE_KEY = 'sanchay_last_user_id'

function isSignupCallbackUrl(): boolean {
  if (typeof window === 'undefined') return false
  if (window.location.pathname !== '/auth/callback') return false
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.get('type') === 'signup' || hash.get('type') === 'signup'
}

function clearUserScopedLocalStorage(opts?: { clearPendingAvatars?: boolean }): void {
  if (typeof localStorage === 'undefined') return
  const clearPendingAvatars = opts?.clearPendingAvatars === true
  localStorage.removeItem('sanchay_offline_session')
  localStorage.removeItem(LAST_USER_STORAGE_KEY)
  const keysToRemove: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k) continue
    if (
      k.startsWith('sanchay_onboarded_') ||
      k.startsWith('sanchay_user_bookmarks_') ||
      (clearPendingAvatars &&
        (k.startsWith('sanchay_user_avatar_') ||
          k.startsWith('sanchay_avatar_pending_delete_') ||
          k.startsWith('sanchay_avatar_pending_upload_')))
    ) {
      keysToRemove.push(k)
    }
  }
  for (const k of keysToRemove) {
    localStorage.removeItem(k)
  }
}

async function resetUserStores(): Promise<void> {
  try {
    const { useSyncStore } = await import('../../../features/sync/stores/syncStore')
    useSyncStore.setState({
      status: 'auth_required',
      pendingCount: 0,
      syncProgress: null,
      lastSyncAt: null,
      lastError: null,
      lastErrorDetail: null,
    })
  } catch {
    // ignore
  }
  try {
    const { useAppLockStore } = await import('./appLockStore')
    useAppLockStore.setState({
      isLocked: false,
      hasPin: false,
      pinLength: null,
      failedAttempts: 0,
      lockoutUntil: null,
      lockoutMonoUntil: null,
      hasBiometric: false,
      biometricEnabled: false,
      loadError: false,
    })
    const { setNativeScreenPrivacy } = await import('../../../lib/platform')
    void setNativeScreenPrivacy(false)
  } catch {
    // ignore
  }
}

/**
 * Ensures local IndexedDB contains at most one user's data.
 * Never wipes local data while unsynced outbox changes exist.
 * When `promptBeforeSwitch` is true, asks the user before switching accounts.
 */
async function ensureSingleLocalUser(
  newUserId: string,
  opts?: EnsureLocalUserOptions,
): Promise<EnsureLocalUserResult> {
  if (!newUserId) return 'same_user'
  const lastUserId =
    typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_USER_STORAGE_KEY) : null

  let mismatchedLocalUser = Boolean(lastUserId && lastUserId !== newUserId)
  if (!mismatchedLocalUser) {
    const [existingProfile, existingAccount, existingTx] = await Promise.all([
      db.profiles.toCollection().first(),
      db.accounts.toCollection().first(),
      db.transactions.toCollection().first(),
    ])
    const existingOwner =
      existingProfile?.userId || existingAccount?.userId || existingTx?.userId
    if (existingOwner && existingOwner !== newUserId) {
      mismatchedLocalUser = true
    }
  }

  if (mismatchedLocalUser) {
    const pendingCount = await db.outbox.count().catch(() => 1)
    if (pendingCount > 0) {
      return 'blocked_unsynced'
    }

    if (opts?.promptBeforeSwitch) {
      if (opts.deferWhenLocked) {
        try {
          const { useAppLockStore } = await import('./appLockStore')
          const lockState = useAppLockStore.getState()
          const hasStoredPin = Boolean(await db.kv.get('app_lock_pin_config'))
          if (hasStoredPin || !lockState.isReady || lockState.isLocked) {
            return 'cancelled'
          }
        } catch {
          return 'cancelled'
        }
      }
      const { confirmDialog } = await import('../../../ui/confirmStore')
      const confirmed = await confirmDialog({
        title: 'Switch account?',
        message:
          'This sign-in belongs to a different account than the one currently stored on this device. Switching will clear the local cache for the previous account.',
        confirmLabel: 'Switch account',
        cancelLabel: 'Keep current account',
        variant: 'danger',
      })
      if (!confirmed) {
        return 'cancelled'
      }
    }

    clearUserScopedLocalStorage({ clearPendingAvatars: false })
    await import('../lib/avatarService')
      .then(({ clearAvatarCache }) => clearAvatarCache(undefined, { preservePending: true }))
      .catch(() => {})
    await import('../../backup/services/autoBackupService')
      .then(({ clearAutoBackupKey }) => clearAutoBackupKey('account_switch'))
      .catch(() => {})
    await db.wipeAll()
    await resetUserStores()
    useAuthStore.setState({ profileSyncedUserId: null })
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_USER_STORAGE_KEY, newUserId)
    }
    return 'switched'
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(LAST_USER_STORAGE_KEY, newUserId)
  }
  return 'same_user'
}

function isNetworkOrFetchError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: unknown; status?: unknown; message?: unknown }
  if (e.name === 'AuthRetryableFetchError') return true
  if (typeof e.status === 'number' && e.status === 0) return true
  const msg = String(e.message ?? '').toLowerCase()
  return (
    msg.includes('fetch') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('offline')
  )
}

function isInvalidSessionAuthError(err: unknown): 'user_banned' | 'session_invalid' | null {
  if (!err || typeof err !== 'object') return null
  if (isNetworkOrFetchError(err)) return null
  const e = err as { status?: unknown; code?: unknown; message?: unknown }
  const code = String(e.code ?? '').toLowerCase()
  const msg = String(e.message ?? '').toLowerCase()

  if (
    code === 'user_banned' ||
    msg.includes('user is banned') ||
    msg.includes('banned') ||
    msg.includes('blocked')
  ) {
    return 'user_banned'
  }

  if (
    e.status === 401 ||
    e.status === 403 ||
    code === 'user_not_found' ||
    code === 'session_not_found' ||
    code === 'bad_jwt' ||
    msg.includes('user_not_found') ||
    msg.includes('user from sub claim') ||
    msg.includes('does not exist') ||
    msg.includes('invalid jwt') ||
    msg.includes('session_not_found') ||
    msg.includes('refresh_token_not_found') ||
    msg.includes('invalid token')
  ) {
    return 'session_invalid'
  }
  return null
}

function isUserCurrentlyBanned(user: { banned_until?: string | null } | null | undefined): boolean {
  if (!user?.banned_until) return false
  const untilMs = Date.parse(user.banned_until)
  return Number.isFinite(untilMs) && untilMs > Date.now()
}

async function getSupabase() {
  const { supabase } = await import('../../../lib/supabase')
  return supabase
}

/** Returns true if an avatar value is a data URI or too long to safely live inside a JWT. */
function isInlineOrOversizedAvatar(value: unknown): value is string {
  return typeof value === 'string' && (value.startsWith('data:') || value.length > 512)
}

/**
 * Moves any legacy base64/oversized `avatar_url` out of `user_metadata` into localStorage
 * and refreshes the session so the JWT stays small enough for PostgREST/Cloudflare headers.
 */
async function scrubOversizedAvatarFromMetadata(
  supabase: Awaited<ReturnType<typeof getSupabase>>,
  session: Session | null | undefined,
): Promise<void> {
  const userId = session?.user?.id
  const rawAvatar = session?.user?.user_metadata?.['avatar_url']
  if (!userId || !isInlineOrOversizedAvatar(rawAvatar)) return

  try {
    if (!localStorage.getItem(`sanchay_user_avatar_${userId}`)) {
      localStorage.setItem(`sanchay_user_avatar_${userId}`, rawAvatar)
    }
    await supabase.auth.updateUser({ data: { avatar_url: null } }).catch(() => {})
    const { data: refreshed } = await supabase.auth.refreshSession()
    if (refreshed.session) {
      useAuthStore.setState({ session: refreshed.session })
    }
  } catch {
    // Best-effort cleanup; ignore when offline or if auth server rejects oversized header
  }
}

/** Check if the URL contains auth-related query/hash params */
function urlHasAuthParams(): boolean {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const authKeys = ['code', 'token_hash', 'error', 'error_description', 'type']
  return authKeys.some((k) => search.has(k) || hash.has(k))
}

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'user_banned'
  | 'network'
  | 'rate_limited'
  | 'unknown'

function classifyAuthError(err: AuthError | null): AuthErrorCode {
  if (!err) return 'unknown'
  const code = ((err as unknown as { code?: string }).code ?? '').toLowerCase()
  const msg = err.message.toLowerCase()
  if (
    code === 'user_banned' ||
    msg.includes('user is banned') ||
    msg.includes('banned') ||
    msg.includes('blocked')
  ) {
    return 'user_banned'
  }
  if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) return 'invalid_credentials'
  if (msg.includes('email not confirmed') || msg.includes('confirm')) return 'email_not_confirmed'
  if (msg.includes('too many') || err.status === 429) return 'rate_limited'
  if (msg.includes('fetch') || msg.includes('network') || msg.includes('failed to fetch')) return 'network'
  return 'unknown'
}

/** `ok: false` means nothing was done because unsynced local changes would be lost. */
export interface SignOutResult {
  ok: boolean
  pending: number
}

export interface SignOutOptions {
  /** Sign out even though some local changes could not be synced (they are lost). */
  discardUnsynced?: boolean
}

/** Tries a final sync and returns how many outbox rows are still unsynced. */
async function flushPendingChanges(): Promise<number> {
  try {
    const { syncEngine } = await import('../../../features/sync/services/syncEngine')
    return await syncEngine.flush(8000)
  } catch {
    return db.outbox.count().catch(() => 0)
  }
}

export interface AuthSignInResult {
  error: AuthErrorCode | null
}

interface AuthState {
  session: Session | null
  profile: Profile | null
  /** User ID whose `profiles` row has completed a server sync_pull in this session. */
  profileSyncedUserId: string | null
  isLoading: boolean
  isSubmitting: boolean
  hydrationStatus: 'idle' | 'loading' | 'ready'
  error: string | null
  authTerminationReason: 'user_banned' | 'session_invalid' | null

  // Actions
  initialize: () => Promise<void>
  validateServerSession: () => Promise<{ valid: boolean; offline?: boolean; reason?: string }>
  ensureLocalUser: (userId: string, opts?: EnsureLocalUserOptions) => Promise<EnsureLocalUserResult>
  hydrateProfile: (userId: string) => Promise<void>
  markProfileSynced: (userId: string) => void
  signIn: (email: string, password: string) => Promise<AuthSignInResult>
  signInWithEmail: (email: string, password: string) => Promise<AuthSignInResult>
  signInOffline: () => Promise<void>
  signUp: (email: string, password: string, displayName?: string) => Promise<{ error: string | null }>
  signUpWithEmail: (email: string, password: string, displayName?: string) => Promise<{ error: string | null }>
  signInWithGoogle: () => Promise<{ error: string | null }>
  signInWithMagicLink: (email: string) => Promise<{ error: string | null }>
  resendConfirmation: (email: string) => Promise<{ error: string | null }>
  signOut: (opts?: SignOutOptions) => Promise<SignOutResult>
  signOutAll: (opts?: SignOutOptions) => Promise<SignOutResult>
  deleteAccount: (opts?: { confirmation?: string; password?: string }) => Promise<{ error: string | null }>
  resetPassword: (email: string) => Promise<{ error: string | null }>
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>
  setProfile: (profile: Profile) => void
  updateUserProfile: (
    displayName: string,
    avatarUrl?: string | null,
    profilePatch?: { avatarPath?: string | null; avatarUpdatedAt?: string | null },
  ) => Promise<{ error: string | null }>
  clearError: () => void
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  profile: null,
  profileSyncedUserId: null,
  isLoading: true,
  isSubmitting: false,
  hydrationStatus: 'idle',
  error: null,
  authTerminationReason: null,

  markProfileSynced: (userId: string) => {
    set({ profileSyncedUserId: userId })
  },

  ensureLocalUser: async (userId: string, opts?: EnsureLocalUserOptions) => {
    return ensureSingleLocalUser(userId, opts)
  },

  validateServerSession: async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { valid: true, offline: true }
    }
    if (_validateInFlight) return _validateInFlight

    _validateInFlight = (async () => {
      try {
        const currentSession = get().session
        const hasOfflineDemo =
          (!import.meta.env.PROD || import.meta.env.VITE_ENABLE_PERF_SEED === '1') &&
          currentSession?.access_token === 'offline_token' &&
          typeof localStorage !== 'undefined' &&
          Boolean(localStorage.getItem('sanchay_offline_session'))
        if (hasOfflineDemo) {
          return { valid: true }
        }

        const supabase = await getSupabase()
        if (typeof supabase.auth.getUser !== 'function') {
          return { valid: true }
        }

        const { data, error } = await supabase.auth.getUser()

        let invalidReason: 'user_banned' | 'session_invalid' | null = null
        if (error) {
          invalidReason = isInvalidSessionAuthError(error)
          if (!invalidReason) {
            // Network/fetch/transient error -> preserve offline session
            return { valid: true, offline: true }
          }
        } else if (isUserCurrentlyBanned(data?.user as { banned_until?: string | null } | null)) {
          invalidReason = 'user_banned'
        } else if (currentSession && !data?.user) {
          invalidReason = 'session_invalid'
        }

        if (invalidReason) {
          if (_unsubscribe) {
            _unsubscribe()
            _unsubscribe = null
          }
          if (_liveQueryUnsubscribe) {
            _liveQueryUnsubscribe()
            _liveQueryUnsubscribe = null
          }
          _listenerRegistered = false

          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          clearUserScopedLocalStorage({ clearPendingAvatars: false })
          await import('../lib/avatarService')
            .then(({ clearAvatarCache }) => clearAvatarCache(undefined, { preservePending: true }))
            .catch(() => {})
          await import('../../backup/services/autoBackupService')
            .then(({ clearAutoBackupKey }) => clearAutoBackupKey('sign_out'))
            .catch(() => {})
          await db.wipeAll()
          await resetUserStores()
          set({
            session: null,
            profile: null,
            profileSyncedUserId: null,
            isLoading: false,
            isSubmitting: false,
            hydrationStatus: 'ready',
            authTerminationReason: invalidReason,
            error: null,
          })
          return { valid: false, reason: invalidReason }
        }

        return { valid: true }
      } catch (err: unknown) {
        if (isNetworkOrFetchError(err)) {
          return { valid: true, offline: true }
        }
        const invalidReason = isInvalidSessionAuthError(err)
        if (invalidReason) {
          try {
            const supabase = await getSupabase()
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          } catch {
            // ignore
          }
          clearUserScopedLocalStorage({ clearPendingAvatars: false })
          await import('../lib/avatarService')
            .then(({ clearAvatarCache }) => clearAvatarCache(undefined, { preservePending: true }))
            .catch(() => {})
          await import('../../backup/services/autoBackupService')
            .then(({ clearAutoBackupKey }) => clearAutoBackupKey('sign_out'))
            .catch(() => {})
          await db.wipeAll()
          await resetUserStores()
          set({
            session: null,
            profile: null,
            profileSyncedUserId: null,
            isLoading: false,
            isSubmitting: false,
            hydrationStatus: 'ready',
            authTerminationReason: invalidReason,
            error: null,
          })
          return { valid: false, reason: invalidReason }
        }
        return { valid: true, offline: true }
      } finally {
        _validateInFlight = null
      }
    })()

    return _validateInFlight
  },

  initialize: async () => {
    // Guard against double-invoke (React StrictMode)
    if (_listenerRegistered) {
      return
    }

    try {
      // In production, skip offline session entirely (except explicit perf benchmark builds)
      if (!import.meta.env.PROD || import.meta.env.VITE_ENABLE_PERF_SEED === '1') {
        const offlineSessionStr = localStorage.getItem('sanchay_offline_session')
        if (offlineSessionStr) {
          try {
            const mockSession = JSON.parse(offlineSessionStr) as Session
            const profile = await profileRepo.getByUserId(mockSession.user.id)
            set({ session: mockSession, profile: profile ?? null, isLoading: false, hydrationStatus: 'ready' })
            _listenerRegistered = true
            return
          } catch {
            localStorage.removeItem('sanchay_offline_session')
          }
        }
      }

      // Decide whether to import Supabase:
      // skip only when there's no sb-* key AND no auth params in URL.
      // Do NOT mark _listenerRegistered here so a subsequent signIn() still attaches onAuthStateChange.
      const hasSupabaseAuth = Object.keys(localStorage).some(
        (key) => key.startsWith('sb-') && key.endsWith('-auth-token'),
      )
      const hasAuthParams = urlHasAuthParams()

      if (!hasSupabaseAuth && !hasAuthParams) {
        set({ session: null, profile: null, isLoading: false, hydrationStatus: 'ready' })
        return
      }

      const supabase = await getSupabase()

      // Register listener FIRST before reading session to avoid race
      _listenerRegistered = true
      const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_OUT') {
          // Clear in-memory state but don't wipe DB here (signOut() does that)
          set({ session: null, profile: null, hydrationStatus: 'ready' })
          if (_liveQueryUnsubscribe) {
            _liveQueryUnsubscribe()
            _liveQueryUnsubscribe = null
          }
          return
        }

        if (_suppressAutoLogin || isSignupCallbackUrl()) {
          return
        }

        if (event === 'PASSWORD_RECOVERY') {
          set({ session, isLoading: false, hydrationStatus: 'ready' })
          return
        }

        if (session?.user) {
          const lastUserId =
            typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_USER_STORAGE_KEY) : null
          if (lastUserId && lastUserId !== session.user.id) {
            return
          }
          set({ session })
          if (isInlineOrOversizedAvatar(session.user.user_metadata?.['avatar_url'])) {
            await scrubOversizedAvatarFromMetadata(supabase, session)
          }

          // Subscribe liveQuery for this user to keep profile in sync with Dexie
          if (_liveQueryUnsubscribe) {
            _liveQueryUnsubscribe()
            _liveQueryUnsubscribe = null
          }
          const { liveQuery } = await import('dexie')
          const observable = liveQuery(() => profileRepo.getByUserId(session.user.id))
          const sub = observable.subscribe({
            next: (profile) => {
              set({ profile: profile ?? null })
            },
          })
          _liveQueryUnsubscribe = () => sub.unsubscribe()

          // Hydrate profile if not already done
          if (get().hydrationStatus !== 'ready') {
            await get().hydrateProfile(session.user.id)
          }

          // Trigger sync on sign-in/token refresh
          if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
            if (event === 'SIGNED_IN') {
              void maybeSendWelcomeEmail(supabase, session)
            }
            import('../../../features/sync/services/syncEngine').then(({ syncEngine }) => {
              void syncEngine.triggerSync(true)
            }).catch(() => { /* sync is optional */ })
          }
        }
      })
      _unsubscribe = () => subscription.unsubscribe()

      if (isSignupCallbackUrl()) {
        set({ session: null, profile: null, isLoading: false, hydrationStatus: 'ready' })
        return
      }

      // Now read the current session
      const { data: { session } } = await supabase.auth.getSession()

      if (session?.user) {
        const switchResult = await ensureSingleLocalUser(session.user.id, {
          promptBeforeSwitch: true,
          deferWhenLocked: true,
        })
        if (switchResult === 'blocked_unsynced' || switchResult === 'cancelled') {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          set({
            session: null,
            profile: null,
            isLoading: false,
            hydrationStatus: 'ready',
            error:
              switchResult === 'blocked_unsynced'
                ? 'Cannot switch accounts while unsynced local changes exist.'
                : 'Session belongs to a different account. Unlock and sign in again to switch accounts.',
          })
          return
        }
        set({ session })
        await scrubOversizedAvatarFromMetadata(supabase, session)
        await get().hydrateProfile(session.user.id)

        // Subscribe liveQuery
        if (_liveQueryUnsubscribe) {
          _liveQueryUnsubscribe()
          _liveQueryUnsubscribe = null
        }
        const { liveQuery } = await import('dexie')
        const observable = liveQuery(() => profileRepo.getByUserId(session.user.id))
        const sub = observable.subscribe({
          next: (profile) => {
            set({ profile: profile ?? null })
          },
        })
        _liveQueryUnsubscribe = () => sub.unsubscribe()

        // Validate against server when online (does not clear session if offline/network error)
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void get().validateServerSession()
        }
      } else {
        set({ session: null, profile: null, isLoading: false, hydrationStatus: 'ready' })
      }
    } catch (e: unknown) {
      console.warn('Auth initialize error:', e)
      set({ session: null, profile: null, isLoading: false, hydrationStatus: 'ready' })
    }
  },

  hydrateProfile: async (userId: string) => {
    set({ hydrationStatus: 'loading' })
    const metaDisplayName = extractUserFullName(get().session?.user)
    try {
      // Step 1: check local DB first
      const local = await profileRepo.getByUserId(userId)
      if (local) {
        const syncedLocal =
          !local.displayName?.trim() && metaDisplayName
            ? await profileRepo.update(userId, { displayName: metaDisplayName })
            : local
        // Apply locale from profile
        if (syncedLocal.locale) {
          const lang = syncedLocal.locale.startsWith('hi') ? 'hi' : 'en'
          const { default: i18n } = await import('../../../i18n/i18n')
          await i18n.changeLanguage(lang)
          document.documentElement.lang = lang
        }
        set({ profile: syncedLocal, isLoading: false, hydrationStatus: 'ready' })
        localStorage.setItem(`sanchay_onboarded_${userId}`, '1')
        return
      }

      // Step 2: not local — try remote fetch if online
      if (navigator.onLine) {
        try {
          const supabase = await getSupabase()
          const { data } = await supabase
            .from('profiles')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle()

          if (data) {
            // Map snake_case → camelCase and put without outbox entry
            const mapped: Profile = {
              id: (data as Record<string, unknown>)['id'] as string,
              userId: (data as Record<string, unknown>)['user_id'] as string,
              displayName: (data as Record<string, unknown>)['display_name'] as string | null,
              baseCurrency: ((data as Record<string, unknown>)['base_currency'] as string) ?? 'INR',
              locale: ((data as Record<string, unknown>)['locale'] as string) ?? 'en-IN',
              timeZone: ((data as Record<string, unknown>)['time_zone'] as string) ?? 'Asia/Kolkata',
              theme: (((data as Record<string, unknown>)['theme'] as string) as 'light' | 'dark' | 'system') ?? 'system',
              accent: ((data as Record<string, unknown>)['accent'] as string) ?? 'emerald',
              defaultAccountId: (data as Record<string, unknown>)['default_account_id'] as string | null,
              hideBalances: Boolean((data as Record<string, unknown>)['hide_balances']),
              weekStart: ((data as Record<string, unknown>)['week_start'] as number) ?? 1,
              monthStartDay: ((data as Record<string, unknown>)['month_start_day'] as number) ?? 1,
              onboardedAt: (data as Record<string, unknown>)['onboarded_at'] as string | null,
              notificationPrefs: ((data as Record<string, unknown>)['notification_prefs'] as Record<string, unknown>) ?? {},
              createdAt: (data as Record<string, unknown>)['created_at'] as string,
              updatedAt: (data as Record<string, unknown>)['updated_at'] as string,
              deletedAt: (data as Record<string, unknown>)['deleted_at'] as string | null,
              serverSeq: (data as Record<string, unknown>)['server_seq'] as number | null,
              version: ((data as Record<string, unknown>)['version'] as number) ?? 1,
            }
            // Put WITHOUT outbox entry — this is a read from server
            await db.profiles.put(mapped)
            const finalProfile =
              !mapped.displayName?.trim() && metaDisplayName
                ? await profileRepo.update(userId, { displayName: metaDisplayName })
                : mapped
            if (finalProfile.locale) {
              const lang = finalProfile.locale.startsWith('hi') ? 'hi' : 'en'
              const { default: i18n } = await import('../../../i18n/i18n')
              await i18n.changeLanguage(lang)
              document.documentElement.lang = lang
            }
            set({ profile: finalProfile, isLoading: false, hydrationStatus: 'ready' })
            if (finalProfile.onboardedAt) {
              localStorage.setItem(`sanchay_onboarded_${userId}`, '1')
            }
            return
          }
        } catch {
          // Remote fetch failed, continue
        }

        // Step 3: trigger a pull sync with timeout
        try {
          const { syncEngine } = await import('../../../features/sync/services/syncEngine')
          await Promise.race([
            syncEngine.pullOnce(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
          ])
          const afterPull = await profileRepo.getByUserId(userId)
          if (afterPull) {
            set({ profile: afterPull, isLoading: false, hydrationStatus: 'ready' })
            if (afterPull.onboardedAt) {
              localStorage.setItem(`sanchay_onboarded_${userId}`, '1')
            }
            return
          }
        } catch {
          // Sync failed or timed out
        }
      }

      // Step 4: new user or offline with no data — mark ready with null profile
      set({ profile: null, isLoading: false, hydrationStatus: 'ready' })
    } catch (e: unknown) {
      console.warn('hydrateProfile error:', e)
      set({ profile: null, isLoading: false, hydrationStatus: 'ready' })
    }
  },

  signInOffline: async () => {
    if (!import.meta.env.DEV) return // Stripped in production bundles

    const offlineUserId = '00000000-0000-0000-0000-000000000001'
    const mockSession = {
      access_token: 'offline_token',
      token_type: 'bearer',
      expires_in: 999999999,
      refresh_token: 'offline_refresh',
      user: {
        id: offlineUserId,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'offline@sanchay.local',
        email_confirmed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        app_metadata: { provider: 'email' },
        user_metadata: { display_name: 'Demo User' },
      },
    } as unknown as Session

    try {
      localStorage.setItem('sanchay_offline_session', JSON.stringify(mockSession))
    } catch {
      // Ignore storage errors
    }

    const profile = await profileRepo.getByUserId(offlineUserId)
    set({ session: mockSession, profile: profile ?? null, isLoading: false, hydrationStatus: 'ready', error: null })
  },

  signIn: async (email, password) => {
    set({ error: null, authTerminationReason: null, isSubmitting: true })
    try {
      const supabase = await getSupabase()
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })

      if (error) {
        const code = classifyAuthError(error)
        set({ error: error.message, isSubmitting: false })
        return { error: code }
      }

      if (isUserCurrentlyBanned(data.user as { banned_until?: string | null } | undefined)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        set({ session: null, profile: null, error: 'User is banned', isSubmitting: false })
        return { error: 'user_banned' }
      }

      if (data.user && !data.user.email_confirmed_at) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        set({ session: null, profile: null, error: 'Email not confirmed', isSubmitting: false })
        return { error: 'email_not_confirmed' }
      }

      // Prompt before switching accounts and never wipe while unsynced changes exist
      if (data.session?.user?.id) {
        const switchResult = await ensureSingleLocalUser(data.session.user.id, {
          promptBeforeSwitch: true,
        })
        if (switchResult === 'blocked_unsynced' || switchResult === 'cancelled') {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          set({
            error:
              switchResult === 'blocked_unsynced'
                ? 'Cannot switch accounts while unsynced local changes exist. Please sync or sign out first.'
                : null,
            isSubmitting: false,
          })
          return { error: 'unknown' }
        }
      }

      // Synchronously set session and clear offline session
      localStorage.removeItem('sanchay_offline_session')
      set({ session: data.session })
      await scrubOversizedAvatarFromMetadata(supabase, data.session)

      // Hydrate profile before resolving
      if (data.session?.user?.id) {
        await get().hydrateProfile(data.session.user.id)
        void maybeSendWelcomeEmail(supabase, data.session)
      }

      // Ensure auth state listener is active (initialize() skips importing Supabase when booted signed-out)
      if (!_listenerRegistered && typeof supabase.auth.onAuthStateChange === 'function') {
        _listenerRegistered = true
        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
          if (event === 'SIGNED_OUT') {
            set({ session: null, profile: null, hydrationStatus: 'ready' })
            if (_liveQueryUnsubscribe) {
              _liveQueryUnsubscribe()
              _liveQueryUnsubscribe = null
            }
            return
          }
          if (_suppressAutoLogin || isSignupCallbackUrl()) {
            return
          }
          if (event === 'PASSWORD_RECOVERY') {
            set({ session })
            return
          }
          if (session?.user) {
            const lastUserId =
              typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_USER_STORAGE_KEY) : null
            if (lastUserId && lastUserId !== session.user.id) {
              return
            }
            set({ session })
            if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
              if (event === 'SIGNED_IN') {
                void maybeSendWelcomeEmail(supabase, session)
              }
              import('../../../features/sync/services/syncEngine')
                .then(({ syncEngine }) => void syncEngine.triggerSync(true))
                .catch(() => {})
            }
          }
        })
        _unsubscribe = () => subscription.unsubscribe()
      }

      import('../../../features/sync/services/syncEngine')
        .then(({ syncEngine }) => {
          void syncEngine.triggerSync(true)
        })
        .catch(() => { /* sync is optional */ })

      set({ isSubmitting: false })
      return { error: null }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      set({ error: msg, isSubmitting: false })
      return { error: 'network' }
    }
  },

  signInWithEmail: async (email, password) => {
    return get().signIn(email, password)
  },

  signUp: async (email, password, displayName) => {
    set({ error: null, isSubmitting: true })
    _suppressAutoLogin = true
    try {
      const supabase = await getSupabase()
      const trimmedName = displayName?.trim() ?? ''
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: getAuthRedirectUrl('/auth/callback'),
          ...(trimmedName
            ? {
                data: {
                  full_name: trimmedName,
                  name: trimmedName,
                  display_name: trimmedName,
                },
              }
            : {}),
        },
      })
      if (error) {
        set({ error: error.message, isSubmitting: false })
        return { error: error.message }
      }
      // Supabase returns empty identities array when email already exists (including banned accounts)
      if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        set({
          session: null,
          profile: null,
          error: 'email_already_registered',
          isSubmitting: false,
        })
        return { error: 'email_already_registered' }
      }
      // Never auto-login after signup; require email verification + password login
      if (data?.session) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
      }
      set({ session: null, profile: null, isSubmitting: false })
      return { error: null }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to sign up'
      set({ error: msg, isSubmitting: false })
      return { error: msg }
    } finally {
      _suppressAutoLogin = false
    }
  },

  signUpWithEmail: async (email, password, displayName) => {
    return get().signUp(email, password, displayName)
  },

  resendConfirmation: async (email) => {
    try {
      const supabase = await getSupabase()
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: {
          emailRedirectTo: getAuthRedirectUrl('/auth/callback'),
        },
      })
      if (error) return { error: error.message }
      return { error: null }
    } catch (e: unknown) {
      return { error: e instanceof Error ? e.message : 'Failed to resend' }
    }
  },

  clearError: () => {
    set({ error: null, authTerminationReason: null })
  },

  signInWithGoogle: async () => {
    const supabase = await getSupabase()
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: getAuthRedirectUrl('/auth/callback'),
      },
    })
    if (error) return { error: error.message }
    return { error: null }
  },

  signInWithMagicLink: async (email) => {
    const supabase = await getSupabase()
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: getAuthRedirectUrl('/auth/callback'),
      },
    })
    if (error) return { error: error.message }
    return { error: null }
  },

  signOut: async (opts) => {
    const userId = get().session?.user?.id

    // Safety: never wipe local data that has not reached the server unless explicitly told to.
    if (!opts?.discardUnsynced) {
      const pending = await flushPendingChanges()
      if (pending > 0) return { ok: false, pending }
    }

    try {
      localStorage.removeItem('sanchay_offline_session')
      if (userId) {
        localStorage.removeItem(`sanchay_onboarded_${userId}`)
      }
      if (_unsubscribe) {
        _unsubscribe()
        _unsubscribe = null
      }
      if (_liveQueryUnsubscribe) {
        _liveQueryUnsubscribe()
        _liveQueryUnsubscribe = null
      }
      _listenerRegistered = false

      const supabase = await getSupabase()
      await supabase.auth.signOut({ scope: 'local' })
    } finally {
      await import('../lib/avatarService')
        .then(({ clearAvatarCache }) => clearAvatarCache(userId, { preservePending: true }))
        .catch(() => {})
      await import('../../backup/services/autoBackupService')
        .then(({ clearAutoBackupKey }) => clearAutoBackupKey('sign_out'))
        .catch(() => {})
      await db.wipeAll()
      set({ session: null, profile: null, profileSyncedUserId: null, hydrationStatus: 'ready' })
    }
    return { ok: true, pending: 0 }
  },

  signOutAll: async (opts) => {
    const userId = get().session?.user?.id

    if (!opts?.discardUnsynced) {
      const pending = await flushPendingChanges()
      if (pending > 0) return { ok: false, pending }
    }

    try {
      localStorage.removeItem('sanchay_offline_session')
      if (userId) {
        localStorage.removeItem(`sanchay_onboarded_${userId}`)
      }
      if (_unsubscribe) {
        _unsubscribe()
        _unsubscribe = null
      }
      if (_liveQueryUnsubscribe) {
        _liveQueryUnsubscribe()
        _liveQueryUnsubscribe = null
      }
      _listenerRegistered = false

      const supabase = await getSupabase()
      await supabase.auth.signOut({ scope: 'global' })
    } finally {
      await import('../lib/avatarService')
        .then(({ clearAvatarCache }) => clearAvatarCache(userId, { preservePending: true }))
        .catch(() => {})
      await import('../../backup/services/autoBackupService')
        .then(({ clearAutoBackupKey }) => clearAutoBackupKey('sign_out'))
        .catch(() => {})
      await db.wipeAll()
      set({ session: null, profile: null, profileSyncedUserId: null, hydrationStatus: 'ready' })
    }
    return { ok: true, pending: 0 }
  },

  deleteAccount: async (opts) => {
    const { session } = get()
    if (!session?.access_token) return { error: 'Not authenticated' }

    try {
      const supabaseUrl =
        (import.meta.env['VITE_SUPABASE_URL'] as string | undefined) || 'http://127.0.0.1:54321'
      const response = await fetch(`${supabaseUrl}/functions/v1/delete-account`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          confirmation: opts?.confirmation ?? 'DELETE',
          ...(opts?.password ? { password: opts.password } : {}),
        }),
      })

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}))
        const errObj = errJson as { error?: string; message?: string }
        return { error: errObj.message || errObj.error || 'Failed to delete account' }
      }

      await import('../lib/avatarService')
        .then(({ clearAvatarCache }) => clearAvatarCache(undefined, { preservePending: false }))
        .catch(() => {})
      await import('../../backup/services/autoBackupService')
        .then(({ clearAutoBackupKey }) => clearAutoBackupKey('deleted'))
        .catch(() => {})
      await db.wipeAll()
      clearUserScopedLocalStorage({ clearPendingAvatars: true })
      await resetUserStores()
      const supabase = await getSupabase()
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
      if (_unsubscribe) {
        _unsubscribe()
        _unsubscribe = null
      }
      if (_liveQueryUnsubscribe) {
        _liveQueryUnsubscribe()
        _liveQueryUnsubscribe = null
      }
      _listenerRegistered = false
      set({
        session: null,
        profile: null,
        profileSyncedUserId: null,
        hydrationStatus: 'ready',
        authTerminationReason: null,
        error: null,
      })
      return { error: null }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      return { error: message }
    }
  },

  resetPassword: async (email) => {
    const supabase = await getSupabase()
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: getAuthRedirectUrl('/auth/callback?type=recovery'),
    })
    if (error) return { error: error.message }
    return { error: null }
  },

  updatePassword: async (newPassword) => {
    set({ isLoading: true, error: null })
    try {
      const supabase = await getSupabase()
      const { data, error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) {
        set({ isLoading: false, error: error.message })
        return { error: error.message }
      }
      set((state) => ({
        isLoading: false,
        error: null,
        ...(state.session && data.user
          ? { session: { ...state.session, user: data.user } }
          : {}),
      }))
      return { error: null }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update password'
      set({ isLoading: false, error: message })
      return { error: message }
    }
  },

  setProfile: (profile) => {
    set({ profile })
  },

  updateUserProfile: async (displayName, avatarUrl, profilePatch) => {
    try {
      const { session } = get()
      const userId = session?.user?.id
      if (!userId) return { error: 'Not authenticated' }

      // 1. Update local IndexedDB profile (only include avatar fields when explicitly provided)
      const patch: Parameters<typeof profileRepo.update>[1] = { displayName }
      if (profilePatch && 'avatarPath' in profilePatch) {
        patch.avatarPath = profilePatch.avatarPath
      }
      if (profilePatch && 'avatarUpdatedAt' in profilePatch) {
        patch.avatarUpdatedAt = profilePatch.avatarUpdatedAt
      }
      const updatedProfile = await profileRepo.update(userId, patch)

      // 2. Cache avatar locally only when a legacy caller explicitly passes avatarUrl
      if (avatarUrl !== undefined) {
        if (avatarUrl) {
          localStorage.setItem(`sanchay_user_avatar_${userId}`, avatarUrl)
        } else {
          localStorage.removeItem(`sanchay_user_avatar_${userId}`)
        }
      }

      // 3. Update Supabase Auth user metadata if available.
      // Never store base64 data URIs or long URLs in user_metadata — they get embedded in every JWT
      // and can exceed PostgREST/gateway header limits (causing HTTP 520 on sync calls).
      const remoteAvatar =
        avatarUrl === undefined
          ? undefined
          : isInlineOrOversizedAvatar(avatarUrl)
            ? null
            : avatarUrl

      try {
        const supabase = await getSupabase()
        const metaUpdate: Record<string, unknown> = { full_name: displayName }
        if (remoteAvatar !== undefined) {
          metaUpdate['avatar_url'] = remoteAvatar
        }
        await supabase.auth.updateUser({ data: metaUpdate })
        if (isInlineOrOversizedAvatar(session?.user?.user_metadata?.['avatar_url'])) {
          await supabase.auth.refreshSession()
        }
      } catch {
        // Ignore Supabase connection / offline failures
      }

      // 4. Update in-memory session and profile
      if (session?.user) {
        const updatedUser = {
          ...session.user,
          user_metadata: {
            ...session.user.user_metadata,
            full_name: displayName,
            ...(remoteAvatar !== undefined ? { avatar_url: remoteAvatar } : {}),
          },
        }
        set({
          profile: updatedProfile,
          session: { ...session, user: updatedUser },
        })
      } else {
        set({ profile: updatedProfile })
      }

      return { error: null }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update profile'
      return { error: msg }
    }
  },
}))
