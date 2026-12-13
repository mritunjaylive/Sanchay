import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'

const { mockRpc } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    rpc: mockRpc,
    from: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}))

import 'fake-indexeddb/auto'
import { addTicketComment } from '../lib/adminApi'
import { transactionRepo } from '../../../db/repositories/transactionRepo'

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
    expect(adminUsersSrc).toContain('perPage = 1000')
    expect(adminUsersSrc).toContain('revoke_user_sessions')
    expect(adminUsersSrc).toContain('delete_user_data')
    expect(adminUsersSrc).toContain('admin_audit_logs')
    expect(adminUsersSrc).toContain("targetUser.app_metadata?.role === 'admin'")

    const welcomeSrc = readFileSync(path.join(functionsRoot, 'send-welcome-email/index.ts'), 'utf-8')
    expect(welcomeSrc).toContain('claim_welcome_email_dispatch')
    expect(welcomeSrc).not.toContain('welcome_email_sent_at')
  })
})
