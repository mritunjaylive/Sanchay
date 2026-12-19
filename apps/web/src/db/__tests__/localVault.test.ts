import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { db } from '../db'
import {
  createLocalVault,
  createLocalVaultMiddleware,
  decryptLocalRecord,
  encryptLocalRecord,
  lockLocalVault,
  migrateLegacyRecords,
  recoverLocalVault,
  saveLocalVaultConfig,
  unlockLocalVault,
} from '../localVault'

describe('local encrypted vault', () => {
  let testDb: Dexie | undefined
  let rawDatabase: IDBDatabase | undefined

  beforeEach(() => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
    lockLocalVault()
  })

  afterEach(async () => {
    lockLocalVault()
    rawDatabase?.close()
    rawDatabase = undefined
    if (testDb) {
      testDb.close()
      await testDb.delete()
      testDb = undefined
    }
    vi.unstubAllGlobals()
  })

  it('encrypts records at rest while preserving indexed reads, updates, and recovery', async () => {
    await db.open()
    const databaseName = 'sanchay-local-vault-tests'
    testDb = new Dexie(databaseName)
    testDb.version(1).stores({
      transactions: 'id,userId,occurredOn,updatedAt',
      pendingUploads: '++id,attachmentId,attempt',
    })
    testDb.use(createLocalVaultMiddleware())
    await testDb.open()
    const schema = testDb.core.table('transactions').schema
    const row = {
      id: 'tx-private',
      userId: 'user-1',
      occurredOn: '2026-12-18',
      amountMinor: 12500,
      payee: 'Private merchant',
      note: 'Sensitive note',
    }
    const created = await createLocalVault('very-long-vault-passphrase')
    saveLocalVaultConfig(created.config)

    const encrypted = await encryptLocalRecord('transactions', schema, row)
    expect(encrypted).toMatchObject({
      id: row.id,
      userId: row.userId,
      occurredOn: row.occurredOn,
    })
    expect(encrypted).not.toHaveProperty('amountMinor')
    expect(encrypted).not.toHaveProperty('payee')
    expect(encrypted).not.toHaveProperty('note')
    await expect(decryptLocalRecord('transactions', schema, encrypted)).resolves.toEqual(row)
    await expect(
      decryptLocalRecord('transactions', schema, { ...encrypted, userId: 'other-user' }),
    ).rejects.toThrow('integrity check failed')

    await testDb.table('transactions').put(row)
    rawDatabase = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const rawRow = await new Promise<unknown>((resolve, reject) => {
      const request = rawDatabase!
        .transaction('transactions', 'readonly')
        .objectStore('transactions')
        .get(row.id)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    expect(rawRow).not.toHaveProperty('amountMinor')
    expect(rawRow).not.toHaveProperty('payee')

    await expect(testDb.table('transactions').get(row.id)).resolves.toEqual(row)
    await expect(
      testDb.table('transactions').where('userId').equals('user-1').first(),
    ).resolves.toEqual(row)
    await testDb.table('transactions').update(row.id, { note: 'updated note' })
    await expect(testDb.table('transactions').get(row.id)).resolves.toMatchObject({
      ...row,
      note: 'updated note',
    })
    const visited: string[] = []
    const cursorKeys: unknown[] = []
    await testDb.table('transactions').toCollection().each((transaction, cursor) => {
      visited.push(transaction.id)
      cursorKeys.push(cursor.primaryKey)
    })
    expect(visited).toEqual([row.id])
    expect(cursorKeys).toEqual([row.id])
    await testDb.table('transactions').where('userId').equals('user-1').modify({
      note: 'updated through indexed range',
    })
    await expect(testDb.table('transactions').get(row.id)).resolves.toMatchObject({
      ...row,
      note: 'updated through indexed range',
    })

    const pending = {
      attachmentId: 'attachment-1',
      blob: new Blob(['private receipt'], { type: 'text/plain' }),
      storagePath: 'local/receipt',
      mimeType: 'text/plain',
      attempt: 0,
      createdAt: '2026-12-18T00:00:00Z',
    }
    const pendingId = await testDb.table('pendingUploads').add(pending)
    if (typeof pendingId !== 'number') throw new Error('Pending upload did not receive a numeric key.')
    await expect(testDb.table('pendingUploads').get(pendingId)).resolves.toMatchObject({
      ...pending,
      id: pendingId,
    })
    const rawPending = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const request = rawDatabase!
        .transaction('pendingUploads', 'readonly')
        .objectStore('pendingUploads')
        .get(pendingId)
      request.onsuccess = () => resolve(request.result as Record<string, unknown>)
      request.onerror = () => reject(request.error)
    })
    expect(rawPending).not.toHaveProperty('blob')

    const legacyRow = { ...row, id: 'legacy-tx', payee: 'Legacy merchant' }
    const legacyTransaction = rawDatabase.transaction('transactions', 'readwrite')
    legacyTransaction.objectStore('transactions').put(legacyRow)
    await new Promise<void>((resolve, reject) => {
      legacyTransaction.oncomplete = () => resolve()
      legacyTransaction.onerror = () => reject(legacyTransaction.error)
    })
    await migrateLegacyRecords([
      { table: testDb.table('transactions'), schema: testDb.core.table('transactions').schema },
      {
        table: testDb.table('pendingUploads'),
        schema: testDb.core.table('pendingUploads').schema,
      },
    ])
    await expect(testDb.table('transactions').get('legacy-tx')).resolves.toEqual(legacyRow)

    const encryptedLegacy = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const request = rawDatabase!
        .transaction('transactions', 'readonly')
        .objectStore('transactions')
        .get('legacy-tx')
      request.onsuccess = () => resolve(request.result as Record<string, unknown>)
      request.onerror = () => reject(request.error)
    })
    expect(encryptedLegacy).not.toHaveProperty('payee')
    rawDatabase.close()
    rawDatabase = undefined

    await expect(unlockLocalVault('incorrect-vault-passphrase')).rejects.toThrow()
    await unlockLocalVault('very-long-vault-passphrase')
    await expect(decryptLocalRecord('transactions', schema, encrypted)).resolves.toEqual(row)

    lockLocalVault()
    await expect(testDb.table('transactions').get(row.id)).rejects.toThrow('Local vault is locked')
    await recoverLocalVault(created.recoveryKey)
    await expect(decryptLocalRecord('transactions', schema, encrypted)).resolves.toEqual(row)
  })
})
