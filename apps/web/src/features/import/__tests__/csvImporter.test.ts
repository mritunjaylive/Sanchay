import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { cleanEntityName } from '../../../db/repositories/categoryRepo'
import { undoImportBatch } from '../services/mmbakParser'
import {
  parseCsvText,
  normalizeCsvDate,
  inspectCsvAccounts,
  inspectCsvCategories,
  inspectCsvDuplicates,
  removeExcessCsvDuplicates,
  purgeAllImportedTransactions,
  importCsvBatch,
} from '../services/csvImporter'
import { calculatePeriodSummary } from '../../../domain/reports'

const USER_ID = '11111111-1111-7111-8111-111111111111'

describe('Full Multi-Account CSV Importer', () => {
  beforeEach(async () => {
    await Promise.all([
      db.transactions.clear(),
      db.transactionTags.clear(),
      db.transactionSplits.clear(),
      db.tags.clear(),
      db.categories.clear(),
      db.accounts.clear(),
      db.kv.clear(),
      db.outbox.clear(),
    ])
  })

  it('parses quoted commas, strips emojis cleanly, and auto-creates accounts, categories, and tags', async () => {
    await accountRepo.create({
      userId: USER_ID,
      name: 'HDFC Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 500000,
      openingDate: '2024-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
    })

    const csv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2024-09-20,09:15,expense,450.50,INR,🏦 HDFC Bank,,🍔 Food,"Cafe, Delhi",Morning coffee,"dining, work"',
      '2024-09-25,18:30,transfer,12000.00,INR,HDFC Bank,ICICI Amazon Card,💳 CC Bill,Card Payment,Monthly bill,credit-bill',
      '2024-10-01,10:00,income,75000.00,INR,HDFC Bank,,Salary,Acme Corp,October salary,',
    ].join('\n')

    const parsed = parseCsvText(csv)
    expect(parsed.headers).toHaveLength(11)
    expect(parsed.rows).toHaveLength(3)
    expect(parsed.detectedMapping.accountCol).toBe('5')
    expect(parsed.detectedMapping.toAccountCol).toBe('6')
    expect(parsed.detectedMapping.categoryCol).toBe('7')
    expect(parsed.detectedMapping.tagCol).toBe('10')

    const summary = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
      fallbackAccountId: '__auto__',
    })

    expect(summary.createdCount).toBe(3)
    // ICICI Amazon Card auto-created; HDFC Bank matched despite leading emoji
    expect(summary.createdAccounts).toBe(1)

    const allAccounts = await db.accounts.filter((a) => !a.deletedAt).toArray()
    expect(allAccounts).toHaveLength(2)
    const iciciCard = allAccounts.find((a) => cleanEntityName(a.name) === 'ICICI Amazon Card')!
    expect(iciciCard.kind).toBe('credit_card')
    expect(iciciCard.openingDate).toBe('2024-09-20')

    const allCategories = await db.categories.filter((c) => !c.deletedAt).toArray()
    expect(allCategories.some((c) => c.kind === 'transfer' && c.name === 'CC Bill')).toBe(true)
    expect(allCategories.some((c) => c.kind === 'expense' && c.name === 'Food')).toBe(true)
    expect(allCategories.some((c) => c.kind === 'income' && c.name === 'Salary')).toBe(true)

    const allTags = await db.tags.filter((tg) => !tg.deletedAt).toArray()
    expect(allTags.map((tg) => tg.name).sort()).toEqual(['credit-bill', 'dining', 'work'])

    // Verify transfer does NOT get counted in expense/income report totals
    const allTxs = await db.transactions.filter((tx) => !tx.deletedAt).toArray()
    const report = calculatePeriodSummary(allTxs, '2024-09-01', '2024-10-31')
    expect(report.expenseMinor).toBe(45050)
    expect(report.incomeMinor).toBe(7500000)
  })

  it('inspects all rows before inferring account kinds and honors accountOverrides on import', async () => {
    const existingBank = await accountRepo.create({
      userId: USER_ID,
      name: 'Primary Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0,
      openingDate: '2024-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
    })

    const csv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-09-01,09:30 AM,Expense,250,INR,Kotak Rupay,,Food,Cafe,Coffee,morning',
      '2026-09-02,10:00 AM,Transfer,250,INR,Kotak Bank,Kotak Rupay,CC Bill,,Card repayment,bill',
      '2026-09-03,11:15 AM,Expense,1200,INR,ICICI PL,,Shopping,Store,Pay later order,',
      '2026-09-04,01:00 PM,Expense,400,INR,Bajaj Pay,,Recharge,Mobile,Wallet pay,',
      '2026-09-05,03:45 PM,Expense,5000,INR,Investments,,Mutual Fund,SIP,Monthly SIP,',
      '2026-09-06,06:20 PM,Expense,150,INR,Cash,,Groceries,Market,Veggies,',
    ].join('\n')

    const parsed = parseCsvText(csv)
    const inspection = inspectCsvAccounts({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      existingAccounts: [existingBank],
      baseCurrency: 'INR',
    })

    expect(inspection.hasBlankSourceAccountRows).toBe(false)
    const byName = new Map(inspection.accounts.map((a) => [a.name, a]))
    expect(byName.get('Kotak Rupay')?.suggestedKind).toBe('credit_card')
    expect(byName.get('ICICI PL')?.suggestedKind).toBe('pay_later')
    expect(byName.get('Bajaj Pay')?.suggestedKind).toBe('wallet')
    expect(byName.get('Investments')?.suggestedKind).toBe('investment')
    expect(byName.get('Cash')?.suggestedKind).toBe('cash')
    expect(byName.get('Kotak Bank')?.suggestedKind).toBe('bank')

    const summary = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: 'user-1',
      baseCurrency: 'INR',
      accountOverrides: {
        [byName.get('Kotak Bank')!.normKey]: {
          targetAccountId: existingBank.id,
          createKind: 'bank',
        },
        [byName.get('Investments')!.normKey]: {
          targetAccountId: '__create__',
          createKind: 'savings',
        },
      },
    })

    expect(summary.createdCount).toBe(6)
    expect(summary.createdAccounts).toBe(5)

    const allAccounts = await db.accounts.filter((a) => !a.deletedAt).toArray()
    expect(allAccounts).toHaveLength(6)
    const findAcc = (name: string) => allAccounts.find((a) => cleanEntityName(a.name) === cleanEntityName(name))!
    expect(findAcc('Kotak Rupay').kind).toBe('credit_card')
    expect(findAcc('ICICI PL').kind).toBe('pay_later')
    expect(findAcc('Bajaj Pay').kind).toBe('wallet')
    expect(findAcc('Investments').kind).toBe('savings')
    expect(findAcc('Cash').kind).toBe('cash')

    const allTxs = await db.transactions.filter((tx) => !tx.deletedAt).toArray()
    const transfer = allTxs.find((tx) => tx.type === 'transfer')!
    expect(transfer.accountId).toBe(existingBank.id)
    expect(transfer.toAccountId).toBe(findAcc('Kotak Rupay').id)
    expect(allTxs.filter((tx) => tx.accountId === findAcc('Kotak Rupay').id)).toHaveLength(1)
    expect(allTxs.filter((tx) => tx.accountId === findAcc('ICICI PL').id)).toHaveLength(1)
  })

  it('recovers rows concatenated onto a single line when trailing Tag newlines are missing and preserves quoted multiline notes', () => {
    const csv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-12-03,22:42,expense,30.0,INR,Kotak Rupay,,Vegetables,Vegetables,Gobhi,2026-12-03,22:42,income,20.0,INR,Bajaj Pay,,Cashback,CC Bill payment,,2026-12-03,22:41,transfer,1500.0,INR,ICICI,ICICI Coral,CC Bill,CC Bill payment,"Line 1\nLine 2",tagA',
      '2026-10-16,18:14,transfer,10000.0,INR,ICICI,Cash,,Cash withdrawal,,ATM',
    ].join('\n')

    const parsed = parseCsvText(csv)
    expect(parsed.rows).toHaveLength(4)
    expect(parsed.rows[0]).toEqual([
      '2026-12-03', '22:42', 'expense', '30.0', 'INR', 'Kotak Rupay', '', 'Vegetables', 'Vegetables', 'Gobhi', '',
    ])
    expect(parsed.rows[1]).toEqual([
      '2026-12-03', '22:42', 'income', '20.0', 'INR', 'Bajaj Pay', '', 'Cashback', 'CC Bill payment', '', '',
    ])
    expect(parsed.rows[2]).toEqual([
      '2026-12-03', '22:41', 'transfer', '1500.0', 'INR', 'ICICI', 'ICICI Coral', 'CC Bill', 'CC Bill payment', 'Line 1\nLine 2', 'tagA',
    ])
    expect(parsed.rows[3]).toEqual([
      '2026-10-16', '18:14', 'transfer', '10000.0', 'INR', 'ICICI', 'Cash', '', 'Cash withdrawal', '', 'ATM',
    ])

    const inspection = inspectCsvAccounts({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      existingAccounts: [],
      baseCurrency: 'INR',
    })
    expect(inspection.accounts.map((a) => a.name).sort()).toEqual([
      'Bajaj Pay', 'Cash', 'ICICI', 'ICICI Coral', 'Kotak Rupay',
    ])

    const categories = inspectCsvCategories({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      existingCategories: [],
    })
    expect(categories.map((c) => `${c.kind}:${c.name}`).sort()).toEqual([
      'expense:Vegetables', 'income:Cashback', 'transfer:CC Bill',
    ])
  })

  it('reconciles excess duplicates safely without deleting genuine repeated CSV transactions, and supports skipDuplicates', async () => {
    const csv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-10-01,09:00,expense,10,INR,Cash,,Transport,Auto,,',
      '2026-10-01,09:00,expense,10,INR,Cash,,Transport,Auto,,',
      '2026-10-02,12:00,expense,250,INR,Kotak Rupay,,Food,Cafe,,',
      '2026-10-03,18:00,income,1000,INR,ICICI,,Salary,Work,,',
    ].join('\n')

    const parsed = parseCsvText(csv)

    // Simulate interrupted first import (first 3 rows imported) + full second import (all 4 rows imported)
    await importCsvBatch({
      rows: parsed.rows.slice(0, 3),
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
    })
    await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
      skipDuplicates: false,
    })

    let activeTxs = await db.transactions.filter((t) => !t.deletedAt).toArray()
    expect(activeTxs).toHaveLength(7) // 3 + 4

    const accounts = await db.accounts.filter((a) => !a.deletedAt).toArray()
    const dupInfo = inspectCsvDuplicates({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      existingAccounts: accounts,
      existingTransactions: activeTxs,
      baseCurrency: 'INR',
    })

    // Excess should be ONLY the 3 duplicate copies (retaining both genuine 2026-10-01 Auto rides!)
    expect(dupInfo.totalCsvValidRows).toBe(4)
    expect(dupInfo.excessDuplicateIds).toHaveLength(3)

    const removed = await removeExcessCsvDuplicates(dupInfo.excessDuplicateIds)
    expect(removed).toBe(3)

    activeTxs = await db.transactions.filter((t) => !t.deletedAt).toArray()
    expect(activeTxs).toHaveLength(4)
    expect(activeTxs.filter((t) => t.payee === 'Auto')).toHaveLength(2)

    // Re-importing with skipDuplicates: true should skip all 4 existing rows
    const rerun = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
      skipDuplicates: true,
    })
    expect(rerun.createdCount).toBe(0)
    expect(rerun.skippedDuplicates).toBe(4)
  })

  it('rejects impossible calendar dates and malformed date strings instead of substituting today (S-08)', async () => {
    expect(normalizeCsvDate('2026-02-30')).toBeNull()
    expect(normalizeCsvDate('2025-02-29')).toBeNull()
    expect(normalizeCsvDate('2026-13-01')).toBeNull()
    expect(normalizeCsvDate('not-a-date')).toBeNull()
    expect(normalizeCsvDate('2024-02-29')).toBe('2024-02-29')
    expect(normalizeCsvDate('29/02/2024')).toBe('2024-02-29')

    const csv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-02-30,09:00,expense,100,INR,Cash,,Food,Bad Date 1,,',
      '2026-13-01,09:00,expense,200,INR,Cash,,Food,Bad Date 2,,',
      'garbage,09:00,expense,300,INR,Cash,,Food,Bad Date 3,,',
      '2026-03-15,09:00,expense,400,INR,Cash,,Food,Valid Date,,',
    ].join('\n')

    const parsed = parseCsvText(csv)
    const summary = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
    })

    expect(summary.createdCount).toBe(1)
    expect(summary.skippedInvalidDates).toBe(3)
    const saved = await db.transactions.filter((t) => !t.deletedAt).toArray()
    expect(saved).toHaveLength(1)
    expect(saved[0]?.occurredOn).toBe('2026-03-15')
  })

  it('reproduces 3,000-row CSV import + undo offline without leaving tombstones in Trash or delete outbox', async () => {
    const header = 'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag'
    const lines = [header]
    for (let i = 1; i <= 3000; i++) {
      lines.push(`2026-01-${String(((i - 1) % 28) + 1).padStart(2, '0')},10:00,expense,${10 + (i % 90)},INR,Cash,,Food,Merchant ${i},Batch row ${i},`)
    }
    const parsed = parseCsvText(lines.join('\n'))
    const summary = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
      skipDuplicates: false,
    })

    expect(summary.createdCount).toBe(3000)
    expect(await db.transactions.where('deletedAt').above('').count()).toBe(0)

    const undone = await undoImportBatch(summary.batchId)
    expect(undone).toBe(3000)
    expect(await db.transactions.count()).toBe(0)
    expect(await db.outbox.where('table').equals('transactions').count()).toBe(0)
    expect(await db.outbox.filter((o) => o.table === 'transactions' && o.op === 'delete').count()).toBe(0)
  }, 180_000)

  it('purges unsynced imported rows cleanly and defaults skipDuplicates to true', async () => {
    const csv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-02-01,10:00,expense,50,INR,Cash,,Food,Bakery,Bun,',
      '2026-02-02,11:00,expense,80,INR,Cash,,Food,Cafe,Tea,',
    ].join('\n')
    const parsed = parseCsvText(csv)
    const first = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
    })
    expect(first.createdCount).toBe(2)

    // Calling importCsvBatch again without explicit skipDuplicates deduplicates automatically
    const duplicateRun = await importCsvBatch({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      userId: USER_ID,
      baseCurrency: 'INR',
    })
    expect(duplicateRun.createdCount).toBe(0)
    expect(duplicateRun.skippedDuplicates).toBe(2)

    const purged = await purgeAllImportedTransactions()
    expect(purged).toBe(2)
    expect(await db.transactions.where('deletedAt').above('').count()).toBe(0)
    expect(await db.outbox.filter((o) => o.table === 'transactions' && o.op === 'delete').count()).toBe(0)
  })

  it('preserves local Trash recovery for unsynced manual deletes without queuing server delete tombstones', async () => {
    const acc = await accountRepo.create({
      userId: USER_ID,
      name: 'Wallet',
      kind: 'cash',
      currency: 'INR',
      openingBalanceMinor: 50000,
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
    })
    const tx = await transactionRepo.create({
      userId: USER_ID,
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 25000,
      toAmountMinor: null,
      baseAmountMinor: 25000,
      fxRate: '1',
      occurredOn: '2026-06-01',
      categoryId: null,
      payee: 'Local Shop',
      note: null,
      paymentMethod: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      adjustmentSign: null,
    })
    expect(await db.outbox.where('[table+rowId]').equals(['transactions', tx.id]).count()).toBe(1)

    await transactionRepo.delete(tx.id)

    // Still recoverable in local Trash, yet 0 delete tombstones queued for cloud sync
    const stored = await db.transactions.get(tx.id)
    expect(stored?.deletedAt).toBeTruthy()
    expect(await db.outbox.where('[table+rowId]').equals(['transactions', tx.id]).count()).toBe(0)

    await transactionRepo.restore(tx.id)
    const restored = await db.transactions.get(tx.id)
    expect(restored?.deletedAt).toBeNull()
    expect(await db.outbox.where('[table+rowId]').equals(['transactions', tx.id]).count()).toBe(1)
  })
})
