import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type AuthListener = (event: string, session: unknown) => void | Promise<void>

const mockListeners: AuthListener[] = []
const mockState = {
  session: null as null | {
    access_token: string
    refresh_token: string
    user: { id: string; email: string }
  },
}

const mockGetSession = vi.fn(async () => ({ data: { session: mockState.session } }))
const mockVerifyOtp = vi.fn()
const mockSignOut = vi.fn(async () => {
  mockState.session = null
  for (const listener of [...mockListeners]) {
    await listener('SIGNED_OUT', null)
  }
  return { error: null }
})
const mockPush = vi.fn(async (_params: unknown) => ({ data: { accepted: [], rejected: [] }, error: null }))
const mockPull = vi.fn(async (_params: unknown) => ({
  data: { rows: [], cursor: 1, has_more: false },
  error: null,
}))
const mockOnAuthStateChange = vi.fn((cb: AuthListener) => {
  mockListeners.push(cb)
  return {
    data: {
      subscription: {
        unsubscribe: () => {
          const idx = mockListeners.indexOf(cb)
          if (idx >= 0) mockListeners.splice(idx, 1)
        },
      },
    },
  }
})
const mockConfirmDialog = vi.fn()

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      verifyOtp: (...args: unknown[]) => mockVerifyOtp(...args),
      signOut: (...args: unknown[]) => mockSignOut(...(args as [])),
      onAuthStateChange: (cb: AuthListener) => mockOnAuthStateChange(cb),
      getUser: async () => ({ data: { user: mockState.session?.user ?? null }, error: null }),
    },
    rpc: (fn: string, params: unknown) =>
      fn === 'sync_push' ? mockPush(params) : mockPull(params),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  },
}))

vi.mock('../../../ui/confirmStore', () => ({
  confirmDialog: (...args: unknown[]) => mockConfirmDialog(...args),
}))

import { db } from '../../../db/db'
import { useAuthStore } from '../stores/authStore'
import { handleNativeAppUrl } from '../../../lib/nativeDeepLink'
import { syncEngine } from '../../sync/services/syncEngine'

describe('Real auth listener + syncEngine on empty device with token_hash link', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    mockListeners.length = 0
    mockState.session = null
    await db.wipeAll()
    localStorage.clear()
    useAuthStore.setState({
      session: null,
      profile: null,
      isLoading: false,
      hydrationStatus: 'ready',
      error: null,
    })
    syncEngine.setLeader(true)
  })

  afterEach(async () => {
    mockListeners.length = 0
    mockState.session = null
    await db.wipeAll()
    localStorage.clear()
  })

  it('does not pull or write to Dexie while confirm dialog is open, and leaves nothing after Cancel', async () => {
    // Register the real authStore onAuthStateChange listener first (as on a live app with no local data)
    localStorage.setItem('sb-test-auth-token', '{"placeholder":true}')
    await useAuthStore.getState().initialize()
    localStorage.removeItem('sb-test-auth-token')
    expect(mockOnAuthStateChange).toHaveBeenCalled()

    let resolveConfirm!: (value: boolean) => void
    const confirmOpen = new Promise<void>((resolve) => {
      mockConfirmDialog.mockImplementationOnce(
        () =>
          new Promise<boolean>((res) => {
            resolveConfirm = res
            resolve()
          }),
      )
    })

    // verifyOtp sets session and fires the REAL onAuthStateChange('SIGNED_IN', ...) listener
    mockVerifyOtp.mockImplementationOnce(async () => {
      const nextSession = {
        access_token: 'tok-attacker',
        refresh_token: 'rt-attacker',
        user: { id: 'attacker-id', email: 'attacker@example.com' },
      }
      mockState.session = nextSession
      for (const listener of [...mockListeners]) {
        await listener('SIGNED_IN', nextSession)
      }
      return { data: { session: nextSession }, error: null }
    })

    const navigate = vi.fn()
    const deepLinkPromise = handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-stranger&type=magiclink',
      navigate,
    )

    // Wait until the confirmation dialog is open and awaiting user decision
    await confirmOpen
    // Allow any microtasks / timers from listeners to run if they were mistakenly triggered
    await new Promise((r) => setTimeout(r, 80))

    // WHILE the confirm dialog is open: nothing pulled, nothing pushed, nothing written to Dexie
    expect(mockPull).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    expect(await db.profiles.count()).toBe(0)
    expect(await db.accounts.count()).toBe(0)
    expect(await db.transactions.count()).toBe(0)
    expect(useAuthStore.getState().session).toBeNull()
    expect(localStorage.getItem('sanchay_last_user_id')).toBeNull()

    // Now simulate user tapping Cancel
    resolveConfirm(false)
    await deepLinkPromise
    await new Promise((r) => setTimeout(r, 50))

    // AFTER Cancel: signed out locally, nothing pulled/pushed, Dexie completely empty
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(mockPull).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    expect(await db.profiles.count()).toBe(0)
    expect(await db.accounts.count()).toBe(0)
    expect(await db.transactions.count()).toBe(0)
    expect(useAuthStore.getState().session).toBeNull()
    expect(localStorage.getItem('sanchay_last_user_id')).toBeNull()
    expect(navigate).toHaveBeenCalledWith('/auth/sign-in', { replace: true })
  })
})
