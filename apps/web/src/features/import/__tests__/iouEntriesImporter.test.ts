import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import { personRepo } from '../../../db/repositories/personRepo'
import { personEntryRepo } from '../../../db/repositories/personEntryRepo'
import {
  buildIouImportKey,
  computeIouVerification,
  importIouEntriesBatch,
  parseIouDate,
  parseIouDirection,
  parseIouEntriesCsv,
  undoIouEntriesImportBatch,
} from '../services/iouEntriesImporter'

const USER_ID = '11111111-1111-4111-8111-111111111111'

describe('iouEntriesImporter', () => {
  beforeEach(async () => {
    await db.wipeAll()
  })

  it('parses fixture CSV with BOM, date formats, commas in amounts, direction synonyms, and flags invalid rows', () => {
    const fixturePath = resolve(__dirname, 'fixtures/iou-entries-sample.csv')
    const raw = '\uFEFF' + readFileSync(fixturePath, 'utf8')
    const res = parseIouEntriesCsv(raw, 'INR')

    expect(res.headerError).toBeNull()
    expect(res.rows).toHaveLength(3)
    expect(res.errors).toHaveLength(1)
    expect(res.errors[0]?.lineNumber).toBe(5)

    expect(res.rows[0]).toMatchObject({
      personName: 'Rahul',
      occurredOn: '2026-11-01',
      occurredTime: '10:00',
      direction: 'gave',
      amountMinor: 150050,
      phone: '+91 9876543210',
      expectedBalanceMinor: 150050,
    })
    expect(res.rows[1]?.occurredOn).toBe('2026-11-15')
    expect(res.rows[2]?.occurredOn).toBe('2026-12-02')
    expect(res.rows[2]?.expectedBalanceMinor).toBe(-30000)

    expect(parseIouDate('2026-12-01')).toBe('2026-12-01')
    expect(parseIouDate('05/03/2026')).toBe('2026-03-05')
    expect(parseIouDate('05-03-2026')).toBe('2026-03-05')
    expect(parseIouDate('31/02/2026')).toBeNull()
    expect(parseIouDate('2026/01/01')).toBeNull()

    expect(parseIouDirection('You Gave')).toBe('gave')
    expect(parseIouDirection('you   got')).toBe('got')
    expect(parseIouDirection('lent')).toBeNull()
  })

  it('verifies expected_balance match and mismatch per person', () => {
    const csv = [
      'person,date,direction,amount,expected_balance',
      'Rahul,2026-11-01,gave,500,500',
      'Rahul,2026-11-02,got,200,300',
      'Priya,2026-11-01,gave,500,400',
    ].join('\n')
    const parsed = parseIouEntriesCsv(csv, 'INR')
    const checks = computeIouVerification(parsed.rows, [], new Map(), {})

    const rahul = checks.find((c) => c.displayName === 'Rahul')!
    expect(rahul.computedNetMinor).toBe(30000)
    expect(rahul.expectedBalanceMinor).toBe(30000)
    expect(rahul.hasMismatch).toBe(false)

    const priya = checks.find((c) => c.displayName === 'Priya')!
    expect(priya.computedNetMinor).toBe(50000)
    expect(priya.expectedBalanceMinor).toBe(40000)
    expect(priya.diffMinor).toBe(10000)
    expect(priya.hasMismatch).toBe(true)
  })

  it('keeps two identical rows on the same day, is idempotent on re-import, supports cutoff, and undoes cleanly', async () => {
    const existing = await personRepo.create({ userId: USER_ID, name: 'Rahul', phone: null, note: null })

    const csv = [
      'person,date,direction,amount,note,phone',
      '  rahul  ,2026-11-01,you gave,100,Chai,',
      'Rahul,2026-11-01,gave,100,Chai,',
      'NewFriend,2026-11-02,got,250,Cab,+91 9000000000',
      'NewFriend,2026-12-20,got,500,Future after cutoff,',
    ].join('\n')

    const parsed = parseIouEntriesCsv(csv, 'INR')
    const key0 = buildIouImportKey(existing.id, parsed.rows[0]!, 0)
    const key1 = buildIouImportKey(existing.id, parsed.rows[1]!, 1)
    expect(key0).not.toBe(key1)

    const first = await importIouEntriesBatch({
      parseResult: parsed,
      userId: USER_ID,
      mappings: {},
      cutoffDate: '2026-11-30',
    })
    expect(first.createdPeopleCount).toBe(1) // matched existing Rahul, created NewFriend
    expect(first.createdEntriesCount).toBe(3) // 2 identical chai rows + 1 cab row
    expect(first.skippedCutoffCount).toBe(1)

    // Re-importing the exact same file creates zero rows
    const second = await importIouEntriesBatch({
      parseResult: parsed,
      userId: USER_ID,
      mappings: {},
      cutoffDate: '2026-11-30',
    })
    expect(second.createdPeopleCount).toBe(0)
    expect(second.createdEntriesCount).toBe(0)
    expect(second.skippedDuplicatesCount).toBe(3)

    // Undo removes ONLY the batch entries and NewFriend (keeps existing Rahul)
    const undone = await undoIouEntriesImportBatch(first.batchId, first.createdPersonIds)
    expect(undone.deletedEntriesCount).toBe(3)
    expect(undone.deletedPeopleCount).toBe(1)
    expect(await personEntryRepo.getAll()).toHaveLength(0)
    expect((await personRepo.getAll()).map((p) => p.id)).toEqual([existing.id])
  })
})
