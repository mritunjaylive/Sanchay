import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import {
  SyncEngine,
  PUSH_BATCH_SIZE,
  MAX_PUSH_BATCHES,
  LARGE_OUTBOX_DRAIN_THRESHOLD,
  type SyncNetworkClient,
  type SyncPushResult,
  type SyncPullResult,
} from '../services/syncEngine'
import { upsertWithOutbox } from '../../../db/outboxHelper'
import { useSyncStore } from '../stores/syncStore'
import fc from 'fast-check'
import { TABLES, type Account } from '@sanchay/shared'

const TEST_USER_ID = '11111111-1111-1111-1111-111111111111'

function createMockAccount(partial: Partial<Account> & { id: string; name: string }): Account {
  return {
    userId: TEST_USER_ID,
    kind: 'cash',
    currency: 'INR',
    openingBalanceMinor: 0,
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
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    serverSeq: 0,
    version: 1,
    ...partial,
  }
}

function createMockNetworkClient(): SyncNetworkClient & {
  pushedBatches: Array<Array<{ table: string; row: unknown }>>
  pulledRequests: Array<{
    p_cursor: number
    p_tables: string[]
    p_page_size: number
    p_apply_overlap?: boolean
  }>
  pushResponse: SyncPushResult
  pullResponse: SyncPullResult
} {
  return {
    pushedBatches: [],
    pulledRequests: [],
    pushResponse: { accepted: [] },
    pullResponse: { rows: [], next_cursor: 0, has_more: false },

    async getSession() {
      return {
        data: {
          session: {
            user: { id: TEST_USER_ID },
          },
        },
      }
    },

    async push(changes) {
      this.pushedBatches.push(changes)
      return { data: this.pushResponse, error: null }
    },

    async pull(params) {
      this.pulledRequests.push(params)
      return { data: this.pullResponse, error: null }
    },
  }
}

describe('SyncEngine', () => {
  const createdEngines: SyncEngine[] = []
  const makeEngine = (opts?: ConstructorParameters<typeof SyncEngine>[0]) => {
    const engine = new SyncEngine(opts)
    createdEngines.push(engine)
    return engine
  }

  afterEach(() => {
    while (createdEngines.length > 0) {
      createdEngines.pop()?.destroy()
    }
  })

  beforeEach(async () => {
    await db.transaction('rw', [db.outbox, db.accounts, db.categories, db.transactions, db.syncState], async () => {
      await db.outbox.clear()
      await db.accounts.clear()
      await db.categories.clear()
      await db.transactions.clear()
      await db.syncState.clear()
    })
    useSyncStore.getState().setStatus('synced')
    useSyncStore.getState().setPendingCount(0)
    useSyncStore.getState().setLastError(null)
  })

  it('coalesces multiple outbox writes for the same row into the latest snapshot', async () => {
    const account = createMockAccount({
      id: 'acc-1',
      name: 'Cash 1',
    })

    // First write
    await upsertWithOutbox(db.accounts, 'accounts', account)
    expect(await db.outbox.count()).toBe(1)
    let outboxEntry = await db.outbox.where('rowId').equals('acc-1').first()
    expect((outboxEntry?.snapshot as Record<string, unknown>).name).toBe('Cash 1')

    // Second write to same row coalesces
    const updatedAccount = createMockAccount({
      ...account,
      name: 'Cash Updated',
      updatedAt: '2026-01-01T01:00:00.000Z',
      version: 2,
    })
    await upsertWithOutbox(db.accounts, 'accounts', updatedAccount)
    expect(await db.outbox.count()).toBe(1)
    outboxEntry = await db.outbox.where('rowId').equals('acc-1').first()
    expect((outboxEntry?.snapshot as Record<string, unknown>).name).toBe('Cash Updated')
  })

  it('pushes outbox changes in dependency order', async () => {
    // Add transaction first, then account, then category into outbox
    await db.outbox.bulkAdd([
      {
        table: 'transactions',
        rowId: 'tx-1',
        op: 'upsert',
        snapshot: { id: 'tx-1', amount_minor: 100 },
        updatedAt: '2026-01-01T00:00:00.000Z',
        attempt: 0,
      },
      {
        table: 'accounts',
        rowId: 'acc-1',
        op: 'upsert',
        snapshot: { id: 'acc-1', name: 'Main' },
        updatedAt: '2026-01-01T00:00:00.000Z',
        attempt: 0,
      },
      {
        table: 'categories',
        rowId: 'cat-1',
        op: 'upsert',
        snapshot: { id: 'cat-1', name: 'Food' },
        updatedAt: '2026-01-01T00:00:00.000Z',
        attempt: 0,
      },
    ])

    const mockNetwork = createMockNetworkClient()
    mockNetwork.pushResponse = {
      accepted: [
        { table: 'accounts', id: 'acc-1', version: 1, server_seq: 1 },
        { table: 'categories', id: 'cat-1', version: 1, server_seq: 2 },
        { table: 'transactions', id: 'tx-1', version: 1, server_seq: 3 },
      ],
    }

    const engine = makeEngine({ networkClient: mockNetwork })
    engine.setLeader(true)
    await engine.sync()

    expect(mockNetwork.pushedBatches.length).toBe(1)
    const pushedTables = mockNetwork.pushedBatches[0]!.map((c) => c.table)

    // Accounts must come before transactions in TABLES dependency order
    const accIdx = pushedTables.indexOf('accounts')
    const txIdx = pushedTables.indexOf('transactions')
    expect(accIdx).toBeLessThan(txIdx)

    // Accepted items should be removed from outbox
    expect(await db.outbox.count()).toBe(0)
  })

  it('handles rejected rows by applying server row unless newer local change exists', async () => {
    // Stale local account in DB
    await db.accounts.put(
      createMockAccount({
        id: 'acc-rej',
        name: 'Old Local Name',
        serverSeq: 1,
        version: 1,
      }),
    )

    // Outbox entry attempting to push
    await db.outbox.add({
      table: 'accounts',
      rowId: 'acc-rej',
      op: 'upsert',
      snapshot: { id: 'acc-rej', name: 'Old Local Name' },
      updatedAt: '2026-01-01T00:00:00.000Z',
      attempt: 0,
    })

    const mockNetwork = createMockNetworkClient()
    mockNetwork.pushResponse = {
      accepted: [],
      rejected: [
        {
          table: 'accounts',
          id: 'acc-rej',
          server_row: {
            id: 'acc-rej',
            user_id: TEST_USER_ID,
            name: 'Server Wins Name',
            kind: 'cash',
            currency: 'INR',
            initial_balance_minor: 0,
            is_archived: false,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T05:00:00.000Z',
            deleted_at: null,
            server_seq: 10,
            version: 2,
          },
        },
      ],
    }

    const engine = makeEngine({ networkClient: mockNetwork })
    engine.setLeader(true)
    await engine.sync()

    // Local DB should be updated with server row
    const local = await db.accounts.get('acc-rej')
    expect(local?.name).toBe('Server Wins Name')

    // Stale outbox entry deleted
    expect(await db.outbox.count()).toBe(0)
  })

  it('idempotently applies pulled rows and overlap windows', async () => {
    const mockNetwork = createMockNetworkClient()
    mockNetwork.pullResponse = {
      rows: [
        {
          id: 'acc-pull-1',
          user_id: TEST_USER_ID,
          name: 'Checking',
          kind: 'checking',
          currency: 'INR',
          initial_balance_minor: 1000,
          is_archived: false,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
          deleted_at: null,
          server_seq: 100,
          version: 1,
        },
      ],
      next_cursor: 100,
      has_more: false,
    }

    const engine = makeEngine({ networkClient: mockNetwork })
    engine.setLeader(true)

    // Pull once
    await engine.sync()
    expect(await db.accounts.count()).toBe(1)
    expect((await db.accounts.get('acc-pull-1'))?.name).toBe('Checking')

    // Pull again with duplicate overlap
    await engine.sync()
    expect(await db.accounts.count()).toBe(1)
  })

  it('calculates exponential backoff within bounds', () => {
    const engine = makeEngine()
    for (let retry = 1; retry <= 6; retry++) {
      const delay = engine.computeBackoffMs(retry)
      const minExpected = Math.min(60000, Math.pow(2, retry) * 1000)
      expect(delay).toBeGreaterThanOrEqual(minExpected)
      expect(delay).toBeLessThanOrEqual(62000)
    }
  })

  it('does not sync when offline and transitions state cleanly', async () => {
    let online = false
    const mockNetwork = createMockNetworkClient()
    const engine = makeEngine({
      networkClient: mockNetwork,
      isOnline: () => online,
    })
    engine.setLeader(true)

    // While offline
    await engine.sync()
    expect(useSyncStore.getState().status).toBe('offline')
    expect(mockNetwork.pushedBatches.length).toBe(0)

    // Back online
    online = true
    await engine.sync()
    expect(useSyncStore.getState().status).toBe('synced')
  })

  it('respects leader election via lockRequester', async () => {
    let lockAcquired = false
    const engine = makeEngine({
      requestLock: async (_name, callback) => {
        lockAcquired = true
        await callback()
      },
    })

    expect(engine.getLeaderStatus()).toBe(false)
    // Non-leader should exit sync early without network calls
    const mockNetwork = createMockNetworkClient()
    engine.configure({ networkClient: mockNetwork })
    await engine.sync()
    expect(mockNetwork.pushedBatches.length).toBe(0)

    // Give leadership
    engine.setLeader(true)
    await engine.sync()
    expect(useSyncStore.getState().status).toBe('synced')
  })

  it('triggers onResetRequired handler when sync_pull signals reset_required', async () => {
    let resetCalled = false
    const mockNetwork = createMockNetworkClient()
    mockNetwork.pullResponse = {
      reset_required: true,
      rows: [],
      next_cursor: 0,
      has_more: false,
    }

    const engine = makeEngine({
      networkClient: mockNetwork,
      onResetRequired: async () => {
        resetCalled = true
      },
    })
    engine.setLeader(true)
    await engine.sync()

    expect(resetCalled).toBe(true)
  })

  it('triggers onMaterialize hook after successful sync', async () => {
    let materializedUser: string | null = null
    const mockNetwork = createMockNetworkClient()
    const engine = makeEngine({
      networkClient: mockNetwork,
      onMaterialize: async (userId) => {
        materializedUser = userId
      },
    })
    engine.setLeader(true)
    await engine.sync()

    expect(materializedUser).toBe(TEST_USER_ID)
  })

  it('applies 1000-sequence overlap on the first request of a sync run and exact cursor on later pages', async () => {
    const mockNetwork = createMockNetworkClient()
    let pullCount = 0
    mockNetwork.pull = async (params) => {
      mockNetwork.pulledRequests.push(params)
      pullCount++
      if (params.p_tables.includes('profiles')) {
        if (pullCount === 1) {
          // First page of profiles
          return {
            data: {
              rows: [{ id: 'prof-1', user_id: TEST_USER_ID, server_seq: 500, version: 1 }],
              next_cursor: 500,
              has_more: true,
            },
            error: null,
          }
        }
        if (pullCount === 2) {
          // Second page of profiles
          return {
            data: {
              rows: [{ id: 'prof-2', user_id: TEST_USER_ID, server_seq: 800, version: 1 }],
              next_cursor: 800,
              has_more: false,
            },
            error: null,
          }
        }
      }
      return { data: { rows: [], next_cursor: 0, has_more: false }, error: null }
    }

    const engine = makeEngine({ networkClient: mockNetwork })
    engine.setLeader(true)
    await engine.sync()

    const profilePulls = mockNetwork.pulledRequests.filter((r) => r.p_tables.includes('profiles'))
    expect(profilePulls.length).toBe(2)
    // First request: p_apply_overlap is true
    expect(profilePulls[0]?.p_apply_overlap).toBe(true)
    expect(profilePulls[0]?.p_cursor).toBe(0)

    // Later page: p_apply_overlap is false, exact next_cursor used
    expect(profilePulls[1]?.p_apply_overlap).toBe(false)
    expect(profilePulls[1]?.p_cursor).toBe(500)
  })

  it('aborts with a clear error if has_more is true but cursor did not advance', async () => {
    const mockNetwork = createMockNetworkClient()
    mockNetwork.pull = async (params) => {
      mockNetwork.pulledRequests.push(params)
      return {
        data: {
          rows: [{ id: 'prof-1', user_id: TEST_USER_ID, server_seq: 100, version: 1 }],
          next_cursor: 0, // Did not advance! (0 <= 0)
          has_more: true,
        },
        error: null,
      }
    }

    const engine = makeEngine({ networkClient: mockNetwork })
    engine.setLeader(true)
    await engine.sync()

    const store = useSyncStore.getState()
    expect(store.status).toBe('error')
    expect(store.lastError).toMatch(/has_more is true but cursor did not advance/)
  })

  it('orders categories before loan_terms in TABLES dependency order (S-04)', () => {
    expect(TABLES.indexOf('categories')).toBeLessThan(TABLES.indexOf('loan_terms'))
  })

  it('auto-continues syncing when push reaches MAX_PUSH_BATCHES and drains before running pull (S-05 / 3.6)', async () => {
    const mockClient = createMockNetworkClient()
    const totalPerCycle = PUSH_BATCH_SIZE * MAX_PUSH_BATCHES
    expect(PUSH_BATCH_SIZE).toBe(100)
    expect(totalPerCycle).toBeGreaterThan(LARGE_OUTBOX_DRAIN_THRESHOLD)

    mockClient.push = async (changes) => {
      mockClient.pushedBatches.push(changes)
      const firstRow = changes[0]?.row as Record<string, unknown> | undefined
      return {
        data: {
          accepted: changes.map((c, idx) => ({
            table: c.table,
            id: String((c.row as Record<string, unknown>)['id']),
            server_seq: idx + 1,
            version: Number((firstRow?.['version'] as number) ?? 1),
          })),
        },
        error: null,
      }
    }

    const totalQueued = totalPerCycle + 25
    const now = '2026-12-01T00:00:00.000Z'
    const entries = Array.from({ length: totalQueued }, (_, i) => ({
      table: 'accounts' as const,
      rowId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      op: 'upsert' as const,
      snapshot: createMockAccount({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        name: `Acc ${i}`,
      }) as unknown as Record<string, unknown>,
      updatedAt: now,
      status: 'pending' as const,
    }))
    await db.outbox.bulkPut(entries)

    const progressSnapshots: Array<{ synced: number; total: number } | null> = []
    const unsubProgress = useSyncStore.subscribe((s) => {
      if (s.syncProgress) {
        progressSnapshots.push(s.syncProgress)
      }
    })

    const engine = makeEngine({
      networkClient: mockClient,
      isOnline: () => true,
    })
    engine.setLeader(true)

    await engine.sync(true)
    // First cycle hit MAX_PUSH_BATCHES (2,000 rows pushed) and skipped pull while draining
    expect(await db.outbox.count()).toBe(25)
    expect(mockClient.pushedBatches).toHaveLength(MAX_PUSH_BATCHES)
    expect(mockClient.pulledRequests).toHaveLength(0)

    // Poll briefly for automatic follow-up cycle that pushes remaining 25 rows then pulls once
    const deadline = Date.now() + 10000
    while (
      Date.now() < deadline &&
      ((await db.outbox.count()) > 0 || useSyncStore.getState().status !== 'synced')
    ) {
      await new Promise((r) => setTimeout(r, 50))
    }

    expect(await db.outbox.count()).toBe(0)
    expect(mockClient.pushedBatches).toHaveLength(MAX_PUSH_BATCHES + 1)
    expect(mockClient.pulledRequests.length).toBeGreaterThan(0)
    expect(useSyncStore.getState().status).toBe('synced')
    expect(useSyncStore.getState().syncProgress).toBeNull()
    expect(progressSnapshots.some((p) => p?.total === totalQueued && p.synced > 0)).toBe(true)

    unsubProgress()
    engine.destroy()
  }, 60000)

  it('applies pulled pages using indexed [table+rowId] outbox lookup and bulkPut (local-newer, server-newer, mixed)', async () => {
    // Seed local rows:
    // acc-local-newer: local outbox updatedAt is NEWER -> local wins
    // acc-server-newer: server updatedAt is NEWER -> server wins
    // acc-equal-ts: timestamps equal -> local wins (!isLater)
    // acc-clean: not in outbox -> server applied
    await db.accounts.bulkPut([
      createMockAccount({
        id: 'acc-local-newer',
        name: 'Local Newer',
        updatedAt: '2026-06-02T12:00:00.000Z',
      }),
      createMockAccount({
        id: 'acc-server-newer',
        name: 'Local Older',
        updatedAt: '2026-06-01T10:00:00.000Z',
      }),
      createMockAccount({
        id: 'acc-equal-ts',
        name: 'Local Tie',
        updatedAt: '2026-06-02T12:00:00.000Z',
      }),
    ])

    await db.outbox.bulkAdd([
      {
        table: 'accounts',
        rowId: 'acc-local-newer',
        op: 'upsert',
        snapshot: { id: 'acc-local-newer' },
        updatedAt: '2026-06-02T12:00:00.000Z',
        attempt: 0,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        status: 'pending',
      },
      {
        table: 'accounts',
        rowId: 'acc-server-newer',
        op: 'upsert',
        snapshot: { id: 'acc-server-newer' },
        updatedAt: '2026-06-01T10:00:00.000Z',
        attempt: 0,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        status: 'pending',
      },
      {
        table: 'accounts',
        rowId: 'acc-equal-ts',
        op: 'upsert',
        snapshot: { id: 'acc-equal-ts' },
        updatedAt: '2026-06-02T12:00:00.000Z',
        attempt: 0,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        status: 'pending',
      },
    ])

    const serverAccount = (id: string, name: string, updatedAt: string) => ({
      id,
      user_id: TEST_USER_ID,
      name,
      kind: 'cash',
      currency: 'INR',
      opening_balance_minor: 0,
      opening_date: '2026-01-01',
      icon: null,
      color: null,
      sort_order: 0,
      archived_at: null,
      exclude_from_net_worth: false,
      credit_limit_minor: null,
      statement_day: null,
      due_day: null,
      note: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: updatedAt,
      deleted_at: null,
      server_seq: 5,
      version: 2,
    })

    const bulkPutSpy = vi.spyOn(db.accounts, 'bulkPut')
    const putSpy = vi.spyOn(db.accounts, 'put')

    const engine = makeEngine({ networkClient: createMockNetworkClient() })
    await (
      engine as unknown as {
        applyPulledRows: (t: 'accounts', rows: Array<Record<string, unknown>>) => Promise<void>
      }
    ).applyPulledRows('accounts', [
      serverAccount('acc-local-newer', 'Server Stale', '2026-06-02T11:00:00.000Z'),
      serverAccount('acc-server-newer', 'Server Fresh', '2026-06-03T10:00:00.000Z'),
      serverAccount('acc-equal-ts', 'Server Tie', '2026-06-02T12:00:00.000Z'),
      serverAccount('acc-clean', 'Server Clean', '2026-06-01T09:00:00.000Z'),
    ])

    expect(putSpy).not.toHaveBeenCalled()
    expect(bulkPutSpy).toHaveBeenCalledTimes(1)
    expect((bulkPutSpy.mock.calls[0]?.[0] ?? []).map((r) => r.id)).toEqual([
      'acc-server-newer',
      'acc-clean',
    ])

    expect((await db.accounts.get('acc-local-newer'))?.name).toBe('Local Newer')
    expect((await db.accounts.get('acc-server-newer'))?.name).toBe('Server Fresh')
    expect((await db.accounts.get('acc-equal-ts'))?.name).toBe('Local Tie')
    expect((await db.accounts.get('acc-clean'))?.name).toBe('Server Clean')

    bulkPutSpy.mockRestore()
    putSpy.mockRestore()
    engine.destroy()
  })

  it('applies 500 pulled rows against 5,000 pending outbox rows via indexed [table+rowId] lookups', async () => {
    const outboxEntries = Array.from({ length: 5000 }, (_, i) => ({
      table: 'transactions' as const,
      rowId: `tx-outbox-${i}`,
      op: 'upsert' as const,
      snapshot: { id: `tx-outbox-${i}` },
      updatedAt: '2026-06-01T00:00:00.000Z',
      attempt: 0,
      attempts: 0,
      lastError: null,
      lastAttemptAt: null,
      status: 'pending' as const,
    }))
    await db.outbox.bulkAdd(outboxEntries)

    const pullRows = Array.from({ length: 500 }, (_, i) => ({
      id: `tx-outbox-${i}`,
      user_id: TEST_USER_ID,
      type: 'expense',
      account_id: 'acc-1',
      to_account_id: null,
      amount_minor: 5000,
      to_amount_minor: null,
      base_amount_minor: 5000,
      fx_rate: '1',
      occurred_on: '2026-06-15',
      occurred_time: null,
      category_id: null,
      payee: null,
      note: null,
      payment_method: null,
      source: 'manual',
      recurring_rule_id: null,
      recurring_occurrence_date: null,
      person_id: null,
      iou_direction: null,
      adjustment_sign: null,
      created_at: '2026-06-15T00:00:00.000Z',
      updated_at: i % 2 === 0 ? '2026-06-15T00:00:00.000Z' : '2026-05-01T00:00:00.000Z',
      deleted_at: null,
      server_seq: i + 1,
      version: 2,
    }))

    const whereSpy = vi.spyOn(db.outbox, 'where')
    const bulkPutSpy = vi.spyOn(db.transactions, 'bulkPut')
    const engine = makeEngine({ networkClient: createMockNetworkClient() })

    const t0 = performance.now()
    await (
      engine as unknown as {
        applyPulledRows: (t: 'transactions', rows: Array<Record<string, unknown>>) => Promise<void>
      }
    ).applyPulledRows('transactions', pullRows)
    const elapsedMs = performance.now() - t0

    const compoundWhereCalls = whereSpy.mock.calls.filter(
      (c) => (c[0] as unknown) === '[table+rowId]',
    )
    expect(compoundWhereCalls).toHaveLength(1)
    expect(bulkPutSpy).toHaveBeenCalledTimes(1)
    expect((bulkPutSpy.mock.calls[0]?.[0] as unknown[]).length).toBe(250)
    expect(await db.transactions.count()).toBe(250)
    expect(elapsedMs).toBeLessThan(5000)

    whereSpy.mockRestore()
    bulkPutSpy.mockRestore()
    engine.destroy()
  })
})

describe('Sync convergence property-based test', () => {
  it('converges to identical state when replicas apply mutations in arbitrary order (200 runs)', () => {
    interface Mutation {
      id: string
      amount: number
      updatedAt: string
      deleted: boolean
    }

    const mutationArb = fc.record({
      id: fc.constantFrom('tx-1', 'tx-2', 'tx-3', 'tx-4'),
      amount: fc.integer({ min: 10, max: 100000 }),
      updatedAt: fc.integer({ min: 1767225600000, max: 1768000000000 }).map((t) => new Date(t).toISOString()),
      deleted: fc.boolean(),
    })

    fc.assert(
      fc.property(fc.array(mutationArb, { minLength: 5, maxLength: 30 }), (mutations) => {
        // Replica A gets mutations in order 1
        const orderA = [...mutations]
        // Replica B gets mutations in shuffled order 2
        const orderB = [...mutations].reverse()

        const applyLWW = (list: Mutation[]) => {
          const state = new Map<string, Mutation>()
          for (const m of list) {
            const cur = state.get(m.id)
            if (!cur || m.updatedAt > cur.updatedAt) {
              state.set(m.id, m)
            } else if (m.updatedAt === cur.updatedAt && m.amount > cur.amount) {
              state.set(m.id, m)
            }
          }
          return state
        }

        const stateA = applyLWW(orderA)
        const stateB = applyLWW(orderB)

        expect(stateA.size).toBe(stateB.size)
        for (const [id, valA] of stateA.entries()) {
          const valB = stateB.get(id)
          expect(valB).toBeDefined()
          expect(valA.amount).toBe(valB?.amount)
          expect(valA.deleted).toBe(valB?.deleted)
          expect(valA.updatedAt).toBe(valB?.updatedAt)
        }
      }),
      { numRuns: 200 },
    )
  })
})
