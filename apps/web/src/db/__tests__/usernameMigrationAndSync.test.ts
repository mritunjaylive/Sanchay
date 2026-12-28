import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Dexie from 'dexie'
import { db } from '../db'
import { fromServer } from '../mapper'
import { profileRepo } from '../repositories/profileRepo'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const UPGRADE_DB_NAME = 'sanchay-v12-to-v13-upgrade-test'

describe('Dexie v13 username migration and sync mapping', () => {
  beforeEach(async () => {
    await db.wipeAll()
  })

  afterEach(async () => {
    await Dexie.delete(UPGRADE_DB_NAME)
  })

  it('upgrades a Dexie v12 database to v13 preserving profiles, accounts, and unsynced outbox items', async () => {
    const v12 = new Dexie(UPGRADE_DB_NAME)
    v12.version(12).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
    })
    const now = '2026-12-28T00:00:00.000Z'
    await v12.table('profiles').put({
      id: USER_ID,
      userId: USER_ID,
      displayName: 'Alice',
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: now,
      baseCurrency: 'INR',
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      theme: 'dark',
      accent: 'emerald',
      defaultAccountId: null,
      hideBalances: false,
      weekStart: 1,
      monthStartDay: 1,
      onboardedAt: now,
      notificationPrefs: {},
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 10,
      version: 2,
    })
    await v12.table('outbox').add({
      table: 'accounts',
      rowId: '22222222-2222-4222-8222-222222222222',
      op: 'upsert',
      snapshot: { id: '22222222-2222-4222-8222-222222222222', name: 'Wallet' },
      updatedAt: now,
      attempt: 0,
      attempts: 0,
      lastError: null,
      lastAttemptAt: null,
      status: 'pending',
    })
    v12.close()

    const v13 = new Dexie(UPGRADE_DB_NAME)
    v13.version(12).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
    })
    v13.version(13).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
    })
    await v13.open()

    const profile = (await v13.table('profiles').get(USER_ID)) as Record<string, unknown>
    expect(profile['displayName']).toBe('Alice')
    expect(profile['avatarPath']).toBe(`${USER_ID}/avatar.webp`)
    expect(profile['username']).toBeUndefined()
    expect(profile['usernameChangedAt']).toBeUndefined()
    expect(await v13.table('outbox').count()).toBe(1)
    v13.close()
  })

  it('strips username fields from profile outbox snapshots on normal edits', async () => {
    const now = '2026-12-28T00:00:00.000Z'
    await db.profiles.put({
      id: USER_ID,
      userId: USER_ID,
      displayName: 'Alice',
      username: 'alice_01',
      usernameChangedAt: now,
      baseCurrency: 'INR',
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      theme: 'system',
      accent: 'emerald',
      defaultAccountId: null,
      hideBalances: false,
      weekStart: 1,
      monthStartDay: 1,
      onboardedAt: now,
      notificationPrefs: {},
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 5,
      version: 1,
    })

    const updated = await profileRepo.update(USER_ID, {
      displayName: 'Alice New',
      baseCurrency: 'USD',
    })
    expect(updated.username).toBe('alice_01')

    const outbox = await db.outbox.where('table').equals('profiles').toArray()
    expect(outbox).toHaveLength(1)
    expect(outbox[0]!.snapshot).not.toHaveProperty('username')
    expect(outbox[0]!.snapshot).not.toHaveProperty('username_changed_at')
    expect(outbox[0]!.snapshot['display_name']).toBe('Alice New')
    expect(outbox[0]!.snapshot['base_currency']).toBe('USD')
  })

  it('persists server-confirmed username locally without queueing an outbox write', async () => {
    const now = '2026-12-28T00:00:00.000Z'
    await db.profiles.put({
      id: USER_ID,
      userId: USER_ID,
      displayName: 'Alice',
      baseCurrency: 'INR',
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      theme: 'system',
      accent: 'emerald',
      defaultAccountId: null,
      hideBalances: false,
      weekStart: 1,
      monthStartDay: 1,
      onboardedAt: now,
      notificationPrefs: {},
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 5,
      version: 1,
    })

    const saved = await profileRepo.updateUsernameLocal(USER_ID, 'alice_ok', now)
    expect(saved?.username).toBe('alice_ok')
    expect(saved?.usernameChangedAt).toBe(now)
    expect((await db.profiles.get(USER_ID))?.username).toBe('alice_ok')
    expect(await db.outbox.count()).toBe(0)
  })

  it('maps server username fields cleanly via fromServer on sync pull', () => {
    const local = fromServer({
      id: USER_ID,
      user_id: USER_ID,
      display_name: 'Alice',
      username: 'alice_01',
      username_changed_at: '2026-12-28T00:00:00.000Z',
    })
    expect(local['username']).toBe('alice_01')
    expect(local['usernameChangedAt']).toBe('2026-12-28T00:00:00.000Z')
  })
})
