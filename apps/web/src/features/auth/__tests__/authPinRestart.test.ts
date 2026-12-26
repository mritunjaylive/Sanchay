import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetSession = vi.fn()
const mockSignOut = vi.fn()
const mockConfirmDialog = vi.fn()

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      getUser: async () => ({ data: { user: null }, error: null }),
    },
  },
}))

vi.mock('../../../ui/confirmStore', () => ({
  confirmDialog: (...args: unknown[]) => mockConfirmDialog(...args),
}))

import { db } from '../../../db/db'
import { useAuthStore } from '../stores/authStore'
import { PIN_CONFIG_KEY, useAppLockStore } from '../stores/appLockStore'

describe('authStore.initialize() with PIN lock and mismatched session', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await db.wipeAll()
    localStorage.clear()
    mockSignOut.mockResolvedValue({ error: null })
    useAppLockStore.setState({ isReady: false, hasPin: false, isLocked: false })
  })

  afterEach(async () => {
    await db.wipeAll()
    localStorage.clear()
  })

  it('does not hang on confirmDialog or wipe local data when PIN lock is configured', async () => {
    localStorage.setItem('sb-test-auth-token', '{"access_token":"x"}')
    localStorage.setItem('sanchay_last_user_id', 'owner-a')
    await db.kv.put({
      key: PIN_CONFIG_KEY,
      value: { v: 2, iterations: 100000, salt: 's', hash: 'h', pinLength: 4, autoLockMinutes: 5 },
    })
    await db.accounts.put({
      id: 'acc-owner-a',
      userId: 'owner-a',
      name: 'Owner A Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 1000,
      openingDate: '2026-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'other-b', email: 'other@example.com' } } },
    })

    await useAuthStore.getState().initialize()

    const state = useAuthStore.getState()
    expect(state.isLoading).toBe(false)
    expect(state.hydrationStatus).toBe('ready')
    expect(state.session).toBeNull()
    expect(mockConfirmDialog).not.toHaveBeenCalled()
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await db.accounts.count()).toBe(1)
    expect(localStorage.getItem('sanchay_last_user_id')).toBe('owner-a')
  })
})
