import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'

const { mockRpc, mockInvoke } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    rpc: mockRpc,
    from: vi.fn(),
    functions: { invoke: mockInvoke },
  },
}))

import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import { addTicketComment, fetchAdminDashboard } from '../lib/adminApi'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { importMmbakBatch, type MmbakParseResult } from '../../import/services/mmbakParser'

describe('Admin & Backend Hardening Invariants', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRpc.mockResolvedValue({ data: { id: 'c-1' }, error: null })
  })

  it('addTicketComment uses the single atomic add_ticket_comment_atomic RPC', async () => {
    await addTicketComment({
      ticketId: 't-1',
      body: '  Checking your transfer logs  ',
      authorRole: 'admin',
      nextStatus: 'resolved',
    })

    expect(mockRpc).toHaveBeenCalledTimes(1)
    expect(mockRpc).toHaveBeenCalledWith('add_ticket_comment_atomic', {
      p_ticket_id: 't-1',
      p_body: 'Checking your transfer logs',
      p_next_status: 'resolved',
    })
  })

  it('transactionRepo rejects self-transfers locally', async () => {
    await expect(
      transactionRepo.create({
        userId: 'user-1',
        type: 'transfer',
        accountId: 'acc-same',
        toAccountId: 'acc-same',
        amountMinor: 1000,
        toAmountMinor: 1000,
        baseAmountMinor: 1000,
        fxRate: '1',
        occurredOn: '2026-12-13',
        categoryId: null,
        payee: null,
        note: null,
        paymentMethod: null,
        adjustmentSign: null,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        personId: null,
      }),
    ).rejects.toThrow(/different/i)
  })

  it('all Supabase Edge Functions pin the exact same @supabase/supabase-js version and hardened guards', () => {
    const functionsRoot = path.resolve(__dirname, '../../../../../../supabase/functions')
    const dirs = readdirSync(functionsRoot).filter((name) => !name.startsWith('_'))

    for (const dir of dirs) {
      const idxPath = path.join(functionsRoot, dir, 'index.ts')
      if (!existsSync(idxPath)) continue
      const content = readFileSync(idxPath, 'utf-8')
      const matches = [...content.matchAll(/esm\.sh\/@supabase\/supabase-js@([^\s'"]+)/g)]
      for (const m of matches) {
        expect(m[1]).toBe('2.45.4')
      }
    }

    const submitAppealSrc = readFileSync(path.join(functionsRoot, 'submit-ban-appeal/index.ts'), 'utf-8')
    expect(submitAppealSrc).not.toContain('listUsers')
    expect(submitAppealSrc).toContain('submit_ban_appeal_by_email')

    const adminUsersSrc = readFileSync(path.join(functionsRoot, 'admin-users/index.ts'), 'utf-8')
    expect(adminUsersSrc).toContain('get_admin_user_stats')
    expect(adminUsersSrc).toContain('list_admin_users')
    expect(adminUsersSrc).not.toContain('listAllUsers')
    expect(adminUsersSrc).not.toContain('auth.admin.listUsers')
    expect(adminUsersSrc).toContain('revoke_user_sessions')
    expect(adminUsersSrc).toContain('delete_user_data')
    expect(adminUsersSrc).toContain('admin_audit_logs')
    expect(adminUsersSrc).toContain("targetUser.app_metadata?.role === 'admin'")

    const welcomeSrc = readFileSync(path.join(functionsRoot, 'send-welcome-email/index.ts'), 'utf-8')
    expect(welcomeSrc).toContain('claim_welcome_email_dispatch')
    expect(welcomeSrc).toContain("status: 'failed'")
    expect(welcomeSrc).not.toContain('welcome_email_sent_at')
  })

  it('fetchAdminDashboard forwards server-side search, filter, page, and pageSize params', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        stats: {
          totalUsers: 120,
          verifiedUsers: 100,
          unverifiedUsers: 18,
          bannedUsers: 2,
          newLast7Days: 5,
          newLast30Days: 20,
        },
        users: [],
        total_count: 2,
        pagination: { page: 2, pageSize: 25, perPage: 25, total: 2, total_count: 2, totalPages: 1 },
      },
      error: null,
    })

    const res = await fetchAdminDashboard({
      search: 'alice',
      filter: 'banned',
      page: 2,
      pageSize: 25,
    })

    expect(mockInvoke).toHaveBeenCalledWith(
      'admin-users?search=alice&filter=banned&page=2&pageSize=25',
      { method: 'GET' },
    )
    expect(res.total_count).toBe(2)
  })

  it('importMmbakBatch skips self-transfers and missing destination transfers instead of turning them into expenses', async () => {
    await db.wipeAll()
    const parsed: MmbakParseResult = {
      layout: 'android',
      format: 'sqlite',
      accounts: [{ id: 'a1', name: 'HDFC', currency: 'INR' }],
      categories: [],
      deletedCount: 0,
      skippedCount: 0,
      skippedFeatures: [],
      transactions: [
        {
          sourceId: 't-self',
          occurredOn: '2026-12-13',
          type: 'transfer',
          amountMinor: 50000,
          toAmountMinor: 50000,
          currency: 'INR',
          accountName: 'HDFC',
          toAccountName: 'HDFC',
          categoryName: null,
          subcategoryName: null,
          payee: null,
          note: null,
        },
        {
          sourceId: 't-missing-dest',
          occurredOn: '2026-12-13',
          type: 'transfer',
          amountMinor: 25000,
          toAmountMinor: 25000,
          currency: 'INR',
          accountName: 'HDFC',
          toAccountName: null,
          categoryName: null,
          subcategoryName: null,
          payee: null,
          note: null,
        },
      ],
    }

    const res = await importMmbakBatch(parsed, 'user-mmbak', 'INR')
    expect(res.createdCount).toBe(0)
    expect(await db.transactions.count()).toBe(0)
  })

  it('fetchAdminDashboard omits defaults, caps search at 100 chars, URL-encodes chars, and surfaces errors', async () => {
    const emptyPayload = { stats: {}, users: [] }

    mockInvoke.mockResolvedValueOnce({ data: emptyPayload, error: null })
    await fetchAdminDashboard()
    expect(mockInvoke).toHaveBeenLastCalledWith('admin-users', { method: 'GET' })

    mockInvoke.mockResolvedValueOnce({ data: emptyPayload, error: null })
    await fetchAdminDashboard({ page: 1, search: '   ', filter: 'all' })
    expect(mockInvoke).toHaveBeenLastCalledWith('admin-users', { method: 'GET' })

    mockInvoke.mockResolvedValueOnce({ data: emptyPayload, error: null })
    await fetchAdminDashboard({ search: 'x'.repeat(500) })
    const cappedPath = mockInvoke.mock.calls.at(-1)![0] as string
    expect(new URLSearchParams(cappedPath.split('?')[1]).get('search')).toHaveLength(100)

    mockInvoke.mockResolvedValueOnce({ data: emptyPayload, error: null })
    await fetchAdminDashboard({ search: 'a&b=c%d' })
    const encodedPath = mockInvoke.mock.calls.at(-1)![0] as string
    expect(new URLSearchParams(encodedPath.split('?')[1]).get('search')).toBe('a&b=c%d')

    mockInvoke.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    await expect(fetchAdminDashboard({ search: 'x' })).rejects.toThrow('boom')
  })
})
