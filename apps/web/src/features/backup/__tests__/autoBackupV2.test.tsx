import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import React from 'react'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import { db } from '../../../db/db'
import { parseEncryptedBackup, restoreBackupPayload } from '../../../lib/backup'
import i18n, { ensureLocaleChunks } from '../../../i18n/i18n'
import AutoBackupCard from '../components/AutoBackupCard'
import { useAutoBackupStore, type AutoBackupFailureCode } from '../stores/autoBackupStore'
import {
  buildAutoBackupFileName,
  clearAutoBackupKey,
  getFilesToPrune,
  isAutoBackupDue,
  loadAutoBackupKey,
  runAutoBackupOnce,
  setupAutoBackupKey,
  translateAutoBackupFailure,
  type AutoBackupFolderAdapter,
} from '../services/autoBackupService'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '99999999-9999-4999-8999-999999999999'
const ACC_ID = '22222222-2222-4222-8222-222222222222'
const TEST_PASSWORD = 'Correct-Horse-Battery-Staple-42!'
const TEST_ITERS = 10_000 // fast in unit tests; prod defaults to 600_000

function createMemoryAdapter(options?: {
  permission?: 'granted' | 'prompt' | 'denied'
  corruptReadBack?: boolean
  failWrite?: boolean
  initialFiles?: Record<string, string>
}): {
  adapter: AutoBackupFolderAdapter
  files: Map<string, string>
  checkPermissionSpy: ReturnType<typeof vi.fn>
  deleteSpy: ReturnType<typeof vi.fn>
} {
  const files = new Map<string, string>(Object.entries(options?.initialFiles ?? {}))
  const checkPermissionSpy = vi.fn(async () => options?.permission ?? 'granted')
  const deleteSpy = vi.fn(async (name: string) => {
    files.delete(name)
  })
  const adapter: AutoBackupFolderAdapter = {
    checkPermission: checkPermissionSpy,
    writeFile: async (name, content) => {
      if (options?.failWrite) throw new Error('Disk full')
      files.set(name, content)
    },
    readFile: async (name) => {
      const val = files.get(name)
      if (val === undefined) throw new Error(`Missing file: ${name}`)
      return options?.corruptReadBack ? `${val.slice(0, -10)}CORRUPTED!` : val
    },
    listFiles: async () => Array.from(files.keys()),
    deleteFile: deleteSpy,
  }
  return { adapter, files, checkPermissionSpy, deleteSpy }
}

async function seedAccount(name = 'Primary Wallet') {
  const now = '2026-12-28T00:00:00.000Z'
  await db.accounts.put({
    id: ACC_ID,
    userId: USER_A,
    name,
    kind: 'cash',
    currency: 'INR',
    openingBalanceMinor: 75000,
    openingDate: '2026-12-01',
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    excludeFromNetWorth: false,
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    lastReconciledAt: null,
    note: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: null,
    version: 1,
  })
}

describe('feat/auto-backup-v2', () => {
  beforeEach(async () => {
    await db.wipeAll()
    await clearAutoBackupKey()
    useAutoBackupStore.setState({
      enabled: true,
      schedule: 'daily',
      keepCount: 3,
      folderName: 'Backups',
      keyConfigured: false,
      permissionState: 'granted',
      ownerUserId: null,
      lastSuccessAt: null,
      lastSuccessFile: null,
      lastSuccessBytes: null,
      lastFailureAt: null,
      lastFailureCode: null,
      lastFailureReason: null,
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('derives a non-extractable CryptoKey, never stores the password, and clears key on sign-out / account switch', async () => {
    const meta = await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
    expect(meta.extractable).toBe(false)
    expect(meta.saltLength).toBe(16)

    // Ensure password never appears in persisted Zustand/localStorage
    const rawStorage = localStorage.getItem('sanchay-auto-backup-v2') ?? ''
    expect(rawStorage).not.toContain(TEST_PASSWORD)
    expect(rawStorage).not.toContain('salt')

    // Key is readable for same user and non-extractable
    const loadedA = await loadAutoBackupKey(USER_A)
    expect(loadedA).not.toBeNull()
    expect(loadedA!.key.extractable).toBe(false)
    expect(loadedA!.salt.byteLength).toBe(16)

    // Account switch (User B) detects mismatch and wipes the key immediately
    const loadedB = await loadAutoBackupKey(USER_B)
    expect(loadedB).toBeNull()
    expect(await loadAutoBackupKey(USER_A)).toBeNull()
    expect(useAutoBackupStore.getState().keyConfigured).toBe(false)
    expect(useAutoBackupStore.getState().clearedReason).toBe('account_switch')
  })

  it('shows needs-setup banner after sign-out or account switch removed the key', async () => {
    const win = window as unknown as { showDirectoryPicker?: unknown }
    const prev = win.showDirectoryPicker
    win.showDirectoryPicker = vi.fn()
    try {
      await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
      useAutoBackupStore.setState({ enabled: true, folderName: 'Backups' })
      await clearAutoBackupKey('sign_out')

      expect(useAutoBackupStore.getState().enabled).toBe(false)
      expect(useAutoBackupStore.getState().keyConfigured).toBe(false)
      expect(useAutoBackupStore.getState().clearedReason).toBe('sign_out')

      const view = render(<AutoBackupCard />)
      expect(view.getByTestId('auto-backup-needs-setup-banner').textContent).toMatch(/signed out/i)
      view.unmount()

      await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
      useAutoBackupStore.setState({ enabled: true, folderName: 'Backups' })
      await clearAutoBackupKey('account_switch')

      const view2 = render(<AutoBackupCard />)
      expect(view2.getByTestId('auto-backup-needs-setup-banner').textContent).toMatch(/switched accounts/i)
      view2.unmount()
    } finally {
      if (prev === undefined) delete win.showDirectoryPicker
      else win.showDirectoryPicker = prev
    }
  })

  it('evaluates scheduling rules accurately and skips when disabled, not due, or locked', async () => {
    await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
    const now = new Date('2026-12-28T12:00:00.000Z')
    const mem = createMemoryAdapter()

    expect(isAutoBackupDue('off', null, now.getTime())).toBe(false)
    expect(isAutoBackupDue('daily', null, now.getTime())).toBe(true)
    expect(isAutoBackupDue('daily', '2026-12-28T06:00:00.000Z', now.getTime())).toBe(false)
    expect(isAutoBackupDue('daily', '2026-12-27T11:00:00.000Z', now.getTime())).toBe(true)
    expect(isAutoBackupDue('weekly', '2026-12-22T12:00:00.000Z', now.getTime())).toBe(false)
    expect(isAutoBackupDue('weekly', '2026-12-20T12:00:00.000Z', now.getTime())).toBe(true)
    expect(isAutoBackupDue('monthly', '2026-12-10T12:00:00.000Z', now.getTime())).toBe(false)
    expect(isAutoBackupDue('monthly', '2026-11-25T12:00:00.000Z', now.getTime())).toBe(true)

    // Locked -> skipped
    const lockedRes = await runAutoBackupOnce({
      trigger: 'start',
      userId: USER_A,
      isLocked: true,
      isAppLockReady: true,
      now,
      adapter: mem.adapter,
      forceSupported: true,
    })
    expect(lockedRes).toEqual({ status: 'skipped', reason: 'locked' })
    expect(mem.files.size).toBe(0)

    // Lock not ready -> skipped
    const notReadyRes = await runAutoBackupOnce({
      trigger: 'resume',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: false,
      now,
      adapter: mem.adapter,
      forceSupported: true,
    })
    expect(notReadyRes).toEqual({ status: 'skipped', reason: 'locked' })

    // Not due -> skipped
    useAutoBackupStore.getState().recordSuccess({
      fileName: buildAutoBackupFileName(now),
      createdAt: '2026-12-28T08:00:00.000Z',
      sizeBytes: 123,
    })
    const notDueRes = await runAutoBackupOnce({
      trigger: 'resume',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now,
      adapter: mem.adapter,
      forceSupported: true,
    })
    expect(notDueRes).toEqual({ status: 'skipped', reason: 'not_due' })

    // Disabled -> skipped
    useAutoBackupStore.setState({ enabled: false, lastSuccessAt: null })
    const disabledRes = await runAutoBackupOnce({
      trigger: 'start',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now,
      adapter: mem.adapter,
      forceSupported: true,
    })
    expect(disabledRes).toEqual({ status: 'skipped', reason: 'disabled' })
  })

  it('prevents overlapping concurrent runs with single-flight guard', async () => {
    await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
    await seedAccount()
    let releaseWrite!: () => void
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve
    })
    const mem = createMemoryAdapter()
    const slowAdapter: AutoBackupFolderAdapter = {
      ...mem.adapter,
      writeFile: async (name, content) => {
        await writeGate
        await mem.adapter.writeFile(name, content)
      },
    }

    const p1 = runAutoBackupOnce({
      trigger: 'start',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now: new Date('2026-12-28T12:00:00.000Z'),
      adapter: slowAdapter,
      forceSupported: true,
    })
    const p2 = runAutoBackupOnce({
      trigger: 'resume',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now: new Date('2026-12-28T12:00:01.000Z'),
      adapter: slowAdapter,
      forceSupported: true,
    })

    expect(await p2).toEqual({ status: 'skipped', reason: 'already_running' })
    releaseWrite()
    expect((await p1).status).toBe('success')
    expect(mem.files.size).toBe(1)
  })

  it('re-requests permission when lost, records failure, and keeps existing backups intact', async () => {
    await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
    const oldFile = 'sanchay-backup-2026-12-01-000000.sanchay.enc'
    const mem = createMemoryAdapter({
      permission: 'denied',
      initialFiles: { [oldFile]: 'old-data' },
    })

    const res = await runAutoBackupOnce({
      trigger: 'start',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now: new Date('2026-12-28T12:00:00.000Z'),
      adapter: mem.adapter,
      forceSupported: true,
    })

    expect(res).toMatchObject({ status: 'failed', reasonCode: 'permission_lost' })
    expect(mem.checkPermissionSpy).toHaveBeenCalledWith(true)
    expect(useAutoBackupStore.getState().permissionState).toBe('denied')
    expect(useAutoBackupStore.getState().lastFailureCode).toBe('permission_lost')
    expect(useAutoBackupStore.getState().lastFailureReason).toBeNull()
    expect(mem.files.has(oldFile)).toBe(true)
    expect(mem.deleteSpy).not.toHaveBeenCalled()
  })

  it('does NOT prune old backups if new backup fails write or verification', async () => {
    await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
    await seedAccount()
    const oldFiles = {
      'sanchay-backup-2026-12-01-000000.sanchay.enc': 'v1',
      'sanchay-backup-2026-12-02-000000.sanchay.enc': 'v2',
      'sanchay-backup-2026-12-03-000000.sanchay.enc': 'v3',
    }

    // Corrupt read-back fails verification
    const corruptMem = createMemoryAdapter({ corruptReadBack: true, initialFiles: oldFiles })
    const res = await runAutoBackupOnce({
      trigger: 'manual',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now: new Date('2026-12-28T12:00:00.000Z'),
      adapter: corruptMem.adapter,
      forceSupported: true,
    })
    expect(res).toMatchObject({ status: 'failed', reasonCode: 'verification_failed' })
    expect(useAutoBackupStore.getState().lastFailureCode).toBe('verification_failed')
    expect(useAutoBackupStore.getState().lastFailureReason).toBeNull()
    // All 3 original backups MUST remain intact; only the corrupt new file is removed
    expect(corruptMem.files.has('sanchay-backup-2026-12-01-000000.sanchay.enc')).toBe(true)
    expect(corruptMem.files.has('sanchay-backup-2026-12-02-000000.sanchay.enc')).toBe(true)
    expect(corruptMem.files.has('sanchay-backup-2026-12-03-000000.sanchay.enc')).toBe(true)
    expect(corruptMem.files.has('sanchay-backup-2026-12-28-120000.sanchay.enc')).toBe(false)
  })

  it('prunes only oldest managed backups after verification and restores on a fresh DB with password alone', async () => {
    await setupAutoBackupKey(TEST_PASSWORD, USER_A, TEST_ITERS)
    await seedAccount('Salary Bank')
    useAutoBackupStore.setState({ keepCount: 3 })

    const mem = createMemoryAdapter({
      initialFiles: {
        'sanchay-backup-2026-12-01-000000.sanchay.enc': 'old1',
        'sanchay-backup-2026-12-10-000000.sanchay.enc': 'old2',
        'sanchay-backup-2026-12-20-000000.sanchay.enc': 'old3',
        'notes.txt': 'do-not-delete',
      },
    })

    expect(getFilesToPrune(Array.from(mem.files.keys()), 3)).toEqual([])

    const res = await runAutoBackupOnce({
      trigger: 'start',
      userId: USER_A,
      isLocked: false,
      isAppLockReady: true,
      now: new Date('2026-12-28T12:00:00.000Z'),
      adapter: mem.adapter,
      forceSupported: true,
    })

    expect(res.status).toBe('success')
    if (res.status !== 'success') return
    expect(res.pruned).toEqual(['sanchay-backup-2026-12-01-000000.sanchay.enc'])
    expect(mem.files.has('notes.txt')).toBe(true)
    expect(mem.files.has('sanchay-backup-2026-12-10-000000.sanchay.enc')).toBe(true)
    expect(mem.files.has('sanchay-backup-2026-12-20-000000.sanchay.enc')).toBe(true)
    expect(mem.files.has(res.fileName)).toBe(true)

    const backupCiphertext = mem.files.get(res.fileName)!

    // Simulate a completely fresh device/database: wipe Dexie AND delete stored CryptoKey!
    await db.wipeAll()
    await clearAutoBackupKey()
    expect(await db.accounts.count()).toBe(0)
    expect(await loadAutoBackupKey(USER_A)).toBeNull()

    // Restore using the PASSWORD ALONE
    const payload = await parseEncryptedBackup(backupCiphertext, TEST_PASSWORD)
    const summary = await restoreBackupPayload(payload, USER_A)
    expect(summary.accounts).toBe(1)
    expect((await db.accounts.get(ACC_ID))?.name).toBe('Salary Bank')
  })

  it('hides AutoBackupCard where local folders are unsupported', () => {
    const win = window as unknown as { showDirectoryPicker?: unknown }
    const prev = win.showDirectoryPicker
    delete win.showDirectoryPicker
    try {
      const { container } = render(<AutoBackupCard />)
      expect(container.firstChild).toBeNull()
    } finally {
      if (prev !== undefined) win.showDirectoryPicker = prev
    }
  })

  it('translates failure codes in English and Hindi and falls back for unknown and legacy messages', async () => {
    const allCodes: AutoBackupFailureCode[] = [
      'key_missing',
      'key_setup_failed',
      'folder_missing',
      'folder_select_failed',
      'permission_lost',
      'write_failed',
      'verification_failed',
      'unknown',
    ]

    const win = window as unknown as { showDirectoryPicker?: unknown }
    const prevPicker = win.showDirectoryPicker
    const prevLang = i18n.language
    win.showDirectoryPicker = vi.fn()

    try {
      // Load settings locale chunks for both languages
      await ensureLocaleChunks(['settings'], { language: 'en' })
      await ensureLocaleChunks(['settings'], { language: 'hi' })

      // English translations for every code
      await i18n.changeLanguage('en')
      const enByCode = Object.fromEntries(
        allCodes.map((code) => {
          const msg = translateAutoBackupFailure(i18n.t, code)
          expect(msg).not.toBe(`autoBackup.errors.${code}`)
          expect(msg.trim().length).toBeGreaterThan(0)
          return [code, msg]
        }),
      ) as Record<AutoBackupFailureCode, string>

      // Hindi translations for every code (distinct from English)
      await i18n.changeLanguage('hi')
      const hiByCode = Object.fromEntries(
        allCodes.map((code) => {
          const msg = translateAutoBackupFailure(i18n.t, code)
          expect(msg).not.toBe(`autoBackup.errors.${code}`)
          expect(msg).not.toBe(enByCode[code])
          expect(msg.trim().length).toBeGreaterThan(0)
          return [code, msg]
        }),
      ) as Record<AutoBackupFailureCode, string>

      // Unrecognized code is coerced to 'unknown' in the store and translated to fallback
      useAutoBackupStore.getState().recordFailure('future_unrecognized_code' as AutoBackupFailureCode)
      expect(useAutoBackupStore.getState().lastFailureCode).toBe('unknown')
      expect(useAutoBackupStore.getState().lastFailureReason).toBeNull()
      expect(translateAutoBackupFailure(i18n.t, 'future_unrecognized_code')).toBe(hiByCode.unknown)

      await i18n.changeLanguage('en')
      expect(translateAutoBackupFailure(i18n.t, 'future_unrecognized_code')).toBe(enByCode.unknown)

      // Legacy stored plain-text error (no code, only lastFailureReason) shows translated fallback
      useAutoBackupStore.setState({
        lastFailureAt: '2026-12-28T10:00:00.000Z',
        lastFailureCode: null,
        lastFailureReason: 'Old raw English failure message',
      })

      await i18n.changeLanguage('en')
      const enView = render(<AutoBackupCard />)
      const enErrText = enView.getByTestId('auto-backup-last-error').textContent ?? ''
      expect(enErrText).toContain(enByCode.unknown)
      expect(enErrText).not.toContain('Old raw English failure message')
      enView.unmount()

      await i18n.changeLanguage('hi')
      const hiView = render(<AutoBackupCard />)
      const hiErrText = hiView.getByTestId('auto-backup-last-error').textContent ?? ''
      expect(hiErrText).toContain(hiByCode.unknown)
      expect(hiErrText).not.toContain('Old raw English failure message')
      hiView.unmount()

      // Legacy persisted state where lastFailureCode is undefined
      useAutoBackupStore.setState({
        lastFailureAt: '2026-12-28T10:00:00.000Z',
        lastFailureCode: undefined as unknown as null,
        lastFailureReason: 'Legacy disk error',
      })
      const legacyView = render(<AutoBackupCard />)
      const legacyErrText = legacyView.getByTestId('auto-backup-last-error').textContent ?? ''
      expect(legacyErrText).toContain(hiByCode.unknown)
      expect(legacyErrText).not.toContain('Legacy disk error')
      legacyView.unmount()
    } finally {
      await i18n.changeLanguage(prevLang || 'en')
      if (prevPicker === undefined) delete win.showDirectoryPicker
      else win.showDirectoryPicker = prevPicker
    }
  })
})
