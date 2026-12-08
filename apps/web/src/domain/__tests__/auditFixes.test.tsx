import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import 'fake-indexeddb/auto'

vi.mock('../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
}))

import type { Account, Transaction, TransactionSplit } from '@sanchay/shared'
import { db } from '../../db/db'
import { upsertWithOutbox, softDeleteWithOutbox } from '../../db/outboxHelper'
import { accountRepo } from '../../db/repositories/accountRepo'
import { resolveCategoryAllocations } from '../splits'
import { accountBalance, computeAccountBalances } from '../balance'
import {
  BACKUP_MIN_PASSPHRASE_LENGTH,
  BACKUP_PBKDF2_ITERATIONS,
  MAX_DECRYPT_ITERATIONS,
  MIN_DECRYPT_ITERATIONS,
  resolveDecryptIterations,
} from '../../lib/crypto'
import { restoreBackupPayload, createEncryptedBackup, type SanchayBackupPayload } from '../../lib/backup'
import { AppLockModal } from '../../features/auth/components/AppLockModal'
import { useAppLockStore } from '../../features/auth/stores/appLockStore'
import {
  PASSWORD_MIN_LENGTH,
  validateBackupPassphrase,
  validatePassword,
  validatePin,
} from '../../features/auth/lib/passwordPolicy'

describe('Security & Bugfix Audit Regressions', () => {
  beforeEach(async () => {
    await db.wipeAll()
    useAppLockStore.setState({
      hasPin: false,
      pinLength: null,
      hasBiometric: false,
      biometricCredentialId: null,
      isLocked: false,
      isAppHidden: false,
      autoLockMinutes: 5,
      failedAttempts: 0,
      lockoutUntil: null,
      lockoutMonoUntil: null,
      lastHiddenMonoAt: null,
      isReady: true,
    })
  })

  it('supports 5- and 6-digit PINs without premature auto-submit at digit 4', async () => {
    const onUnlock = vi.fn().mockResolvedValue({ success: true })

    render(<AppLockModal isOpen={true} pinLength={6} onUnlock={onUnlock} />)

    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByRole('button', { name: d }))
    }
    expect(onUnlock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '5' }))
    expect(onUnlock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '6' }))
    await waitFor(() => {
      expect(onUnlock).toHaveBeenCalledWith('123456')
    })
  })

  it('persists pinLength and serializes concurrent PIN unlock attempts via mutex', async () => {
    const store = useAppLockStore.getState()
    await store.setPin('123456', 5)
    expect(useAppLockStore.getState().pinLength).toBe(6)

    useAppLockStore.getState().lock()
    const results = await Promise.all([
      useAppLockStore.getState().verifyAndUnlock('000001'),
      useAppLockStore.getState().verifyAndUnlock('000002'),
      useAppLockStore.getState().verifyAndUnlock('000003'),
      useAppLockStore.getState().verifyAndUnlock('000004'),
      useAppLockStore.getState().verifyAndUnlock('000005'),
    ])

    // 5th sequential execution inside mutex hits 30s lockout
    expect(results[4]?.success).toBe(false)
    expect(results[4]?.lockoutSeconds).toBe(30)
    expect(useAppLockStore.getState().failedAttempts).toBe(5)
  })

  it('prevents bypassing auto-lock by winding wall clock backwards', async () => {
    await useAppLockStore.getState().setPin('1234', 5)
    let fakeClock = 1_700_000_000_000
    await useAppLockStore.getState().handleVisibilityChange(true, () => fakeClock)
    expect(useAppLockStore.getState().isLocked).toBe(false)

    // Clock wound back by 10 minutes
    fakeClock -= 600_000
    await useAppLockStore.getState().handleVisibilityChange(false, () => fakeClock)
    expect(useAppLockStore.getState().isLocked).toBe(true)
  })

  it('uses [table+rowId] compound index for outbox coalescing and transactional soft deletes', async () => {
    const acc = await accountRepo.create({
      userId: '11111111-1111-4111-8111-111111111111',
      name: 'Wallet',
      kind: 'wallet',
      currency: 'INR',
      openingBalanceMinor: 10_000,
      openingBilledMinor: 0,
      openingDate: '2026-04-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      currentValueMinor: null,
      valuedAt: null,
      note: null,
    })

    await upsertWithOutbox(db.accounts, 'accounts', {
      ...acc,
      name: 'Wallet Edited',
      version: 2,
    })
    expect(await db.outbox.where('[table+rowId]').equals(['accounts', acc.id]).count()).toBe(1)

    await softDeleteWithOutbox(db.accounts, 'accounts', acc.id)
    const entry = await db.outbox.where('[table+rowId]').equals(['accounts', acc.id]).first()
    expect(entry?.op).toBe('delete')
    expect((await db.accounts.get(acc.id))?.deletedAt).toBeTruthy()
  })

  it('allocates split base amounts via BigInt largest-remainder so splits sum exactly to parent', () => {
    const tx: Transaction = {
      id: 'tx-split',
      userId: 'u-1',
      type: 'expense',
      accountId: 'acc-1',
      toAccountId: null,
      amountMinor: 100, // 1.00 USD
      toAmountMinor: null,
      baseAmountMinor: 100, // keep exact comparison cleanly via uneven FX below
      fxRate: '1.01',
      occurredOn: '2026-04-10',
      occurredTime: null,
      categoryId: null,
      payee: null,
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      source: 'manual',
      createdAt: '2026-04-10T00:00:00Z',
      updatedAt: '2026-04-10T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    // Scenario: parent amountMinor = 100, converted baseAmountMinor = 101 across 3 equal-ish splits (33, 33, 34 -> base should sum to 101, whereas naive rounding 33*1.01=33, 33*1.01=33, 34*1.01=34 sums to 100!)
    const txWithDrift = { ...tx, baseAmountMinor: 101 }
    const splits: TransactionSplit[] = [
      { id: 's1', userId: 'u-1', transactionId: tx.id, categoryId: 'c1', amountMinor: 33, note: null, createdAt: '', updatedAt: '', deletedAt: null, serverSeq: null, version: 1 },
      { id: 's2', userId: 'u-1', transactionId: tx.id, categoryId: 'c2', amountMinor: 33, note: null, createdAt: '', updatedAt: '', deletedAt: null, serverSeq: null, version: 1 },
      { id: 's3', userId: 'u-1', transactionId: tx.id, categoryId: 'c3', amountMinor: 34, note: null, createdAt: '', updatedAt: '', deletedAt: null, serverSeq: null, version: 1 },
    ]

    const allocated = resolveCategoryAllocations(txWithDrift, new Map([[tx.id, splits]]))
    const sum = allocated.reduce((acc, a) => acc + a.amountMinor, 0)
    expect(sum).toBe(101)
  })

  it('rejects malformed backup rows atomically without leaving partial restores and clears serverSeq', async () => {
    const validPayload: SanchayBackupPayload = {
      exportedAt: '2026-04-10T00:00:00Z',
      version: 2,
      accounts: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          userId: '22222222-2222-4222-8222-222222222222',
          name: 'Valid Bank',
          kind: 'bank',
          currency: 'INR',
          openingBalanceMinor: 5000,
          openingDate: '2026-01-01',
          icon: null,
          color: null,
          archivedAt: null,
          creditLimitMinor: null,
          statementDay: null,
          dueDay: null,
          note: null,
          serverSeq: 999,
        },
      ],
      transactions: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          userId: '22222222-2222-4222-8222-222222222222',
          type: 'invalid_type', // intentionally invalid
          accountId: '11111111-1111-4111-8111-111111111111',
          amountMinor: 100,
          occurredOn: '2026-04-01',
        },
      ],
    }

    await expect(restoreBackupPayload(validPayload, 'u-new')).rejects.toThrow(/Invalid transactions record/i)
    expect(await db.accounts.count()).toBe(0)

    // Now test valid restore clears serverSeq
    await restoreBackupPayload({ ...validPayload, transactions: [] }, 'u-new')
    const saved = await db.accounts.get('11111111-1111-4111-8111-111111111111')
    expect(saved?.serverSeq).toBeNull()
  })

  it('bounds PBKDF2 iterations and enforces strong backup passphrases & 10-char password rules', async () => {
    expect(BACKUP_PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(600_000)
    expect(BACKUP_MIN_PASSPHRASE_LENGTH).toBe(12)
    expect(PASSWORD_MIN_LENGTH).toBe(10)

    expect(resolveDecryptIterations(MIN_DECRYPT_ITERATIONS)).toBe(MIN_DECRYPT_ITERATIONS)
    expect(() => resolveDecryptIterations(500)).toThrow()
    expect(() => resolveDecryptIterations(MAX_DECRYPT_ITERATIONS + 1)).toThrow()
    await expect(createEncryptedBackup('short8ch')).rejects.toThrow(/at least 12/i)

    expect(validatePassword('123456789').isValid).toBe(false)
    expect(validatePassword('StrongPass10!').isValid).toBe(true)
    expect(validateBackupPassphrase('short-pass').isValid).toBe(false)
    expect(validateBackupPassphrase('VeryStrongBackup12').isValid).toBe(true)
    expect(validatePin('123')).toBe(false)
    expect(validatePin('123456')).toBe(true)
  })

  it('computes all account balances in a single O(A+T) pass matching accountBalance()', () => {
    const accA: Account = {
      id: 'a1', userId: 'u1', name: 'Bank', kind: 'bank', currency: 'INR',
      openingBalanceMinor: 100_000, openingBilledMinor: 0, openingDate: '2026-01-01',
      icon: null, color: null, sortOrder: 0, archivedAt: null, excludeFromNetWorth: false,
      creditLimitMinor: null, statementDay: null, dueDay: null, currentValueMinor: null, valuedAt: null,
      note: null, createdAt: '', updatedAt: '', deletedAt: null, serverSeq: null, version: 1,
    }
    const accB: Account = { ...accA, id: 'a2', name: 'Wallet', kind: 'wallet', openingBalanceMinor: 5_000 }
    const txs: Transaction[] = [
      {
        id: 't1', userId: 'u1', type: 'transfer', accountId: 'a1', toAccountId: 'a2',
        amountMinor: 25_000, toAmountMinor: 25_000, baseAmountMinor: 25_000, fxRate: '1',
        occurredOn: '2026-04-01', occurredTime: null, categoryId: null, payee: null, note: null,
        paymentMethod: null, adjustmentSign: null, recurringRuleId: null, recurringOccurrenceDate: null,
        source: 'manual', createdAt: '', updatedAt: '', deletedAt: null, serverSeq: null, version: 1,
      },
      {
        id: 't2', userId: 'u1', type: 'expense', accountId: 'a2', toAccountId: null,
        amountMinor: 3_000, toAmountMinor: null, baseAmountMinor: 3_000, fxRate: '1',
        occurredOn: '2026-04-02', occurredTime: null, categoryId: null, payee: null, note: null,
        paymentMethod: null, adjustmentSign: null, recurringRuleId: null, recurringOccurrenceDate: null,
        source: 'manual', createdAt: '', updatedAt: '', deletedAt: null, serverSeq: null, version: 1,
      },
    ]

    const map = computeAccountBalances([accA, accB], txs)
    expect(map.get('a1')).toBe(accountBalance(accA, txs))
    expect(map.get('a2')).toBe(accountBalance(accB, txs))
  })
})
