import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../../db/db'
import { SyncEngine } from '../services/syncEngine'
import { useSyncStore } from '../stores/syncStore'

describe('SyncEngine local owner mismatch guard', () => {
  beforeEach(async () => {
    await db.wipeAll()
    localStorage.clear()
    useSyncStore.setState({ status: 'synced', pendingCount: 0, lastError: null, lastErrorDetail: null })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await db.wipeAll()
    localStorage.clear()
  })

  it('refuses to push or pull when session user differs from sanchay_last_user_id', async () => {
    localStorage.setItem('sanchay_last_user_id', 'owner-a')
    await db.outbox.add({
      table: 'accounts',
      rowId: 'acc-1',
      op: 'upsert',
      snapshot: { id: 'acc-1', user_id: 'owner-a' },
      updatedAt: '2026-12-27T00:00:00Z',
      attempt: 0,
      attempts: 0,
      lastError: null,
      lastAttemptAt: null,
      status: 'pending',
    })

    const mockPush = vi.fn()
    const mockPull = vi.fn()
    const engine = new SyncEngine({
      networkClient: {
        getSession: async () => ({
          data: { session: { user: { id: 'user-b' } } },
        }),
        push: mockPush,
        pull: mockPull,
      },
      isOnline: () => true,
    })

    await engine.sync(true)
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockPull).not.toHaveBeenCalled()
    expect(useSyncStore.getState().status).toBe('auth_required')
    expect(await db.outbox.count()).toBe(1)

    await engine.pullOnce()
    expect(mockPull).not.toHaveBeenCalled()
  })

  it('refuses to push or pull when existing DB row owner differs from session user', async () => {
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

    const mockPush = vi.fn()
    const mockPull = vi.fn()
    const engine = new SyncEngine({
      networkClient: {
        getSession: async () => ({
          data: { session: { user: { id: 'user-b' } } },
        }),
        push: mockPush,
        pull: mockPull,
      },
      isOnline: () => true,
    })

    await engine.sync(true)
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockPull).not.toHaveBeenCalled()
    expect(useSyncStore.getState().status).toBe('auth_required')
  })
})
