/**
 * features/backup/services/autoBackupService.ts
 *
 * Local-folder-only automatic encrypted backups reusing Sanchay's standard
 * PBKDF2-SHA256 + AES-256-GCM `.sanchay.enc` v1 envelope (`lib/backup.ts`).
 *
 * Security invariants:
 * - Derives a NON-EXTRACTABLE CryptoKey once at setup; NEVER stores the password.
 * - Stores `{ userId, key, salt, iterations }` in standalone IndexedDB so backups
 *   can run on app start and resume without re-prompting, and stay restorable on
 *   any fresh database with the password alone.
 * - Removes the CryptoKey and folder handle on sign-out and account switch.
 * - Verifies every newly written backup by reading it back and decrypting it
 *   before pruning older copies.
 * - Never runs while the app lock is active or while another backup is in flight.
 */

import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import {
  BACKUP_MIN_PASSPHRASE_LENGTH,
  BACKUP_PBKDF2_ITERATIONS,
  decryptWithCryptoKey,
  deriveBackupCryptoKey,
} from '../../../lib/crypto'
import { createEncryptedBackupWithKey } from '../../../lib/backup'
import {
  isKnownAutoBackupFailureCode,
  useAutoBackupStore,
  type AutoBackupFailureCode,
  type AutoBackupPermissionState,
  type AutoBackupSchedule,
} from '../stores/autoBackupStore'
import type { TFunction } from 'i18next'

export function translateAutoBackupFailure(
  t: TFunction,
  code: AutoBackupFailureCode | string | null | undefined,
): string {
  const fallbacks: Record<AutoBackupFailureCode, string> = {
    key_missing: 'Backup password is not configured. Set a backup password to enable automatic backups.',
    key_setup_failed: 'Could not configure backup key.',
    folder_missing: 'No backup folder selected. Choose a folder to save automatic backups.',
    folder_select_failed: 'Could not select folder. Please try again.',
    permission_lost: 'Folder permission was lost. Re-grant folder access to resume automatic backups.',
    write_failed: 'Could not write backup file to the selected folder.',
    verification_failed: 'New backup verification failed. Older backups were kept.',
    unknown: 'Automatic backup failed. Please try again.',
  }
  const safeCode: AutoBackupFailureCode = isKnownAutoBackupFailureCode(code) ? code : 'unknown'
  return t(`autoBackup.errors.${safeCode}`, fallbacks[safeCode])
}

const IDB_NAME = 'sanchay-auto-backup-v2'
const IDB_VERSION = 1
const KEY_STORE = 'keys'
const HANDLE_STORE = 'handles'
const KEY_SLOT = 'active'
const HANDLE_SLOT = 'backupDir'

const FILE_PREFIX = 'sanchay-backup-'
const FILE_SUFFIX = '.sanchay.enc'
const ANDROID_DIR = 'SanchayBackups'

export interface StoredAutoBackupKey {
  userId: string | null
  key: CryptoKey
  salt: Uint8Array
  iterations: number
  createdAt: string
}

export interface AutoBackupFolderAdapter {
  checkPermission: (requestIfNeeded: boolean) => Promise<AutoBackupPermissionState>
  writeFile: (fileName: string, content: string) => Promise<void>
  readFile: (fileName: string) => Promise<string>
  listFiles: () => Promise<string[]>
  deleteFile: (fileName: string) => Promise<void>
}

export type AutoBackupRunResult =
  | {
      status: 'success'
      fileName: string
      createdAt: string
      sizeBytes: number
      pruned: string[]
    }
  | {
      status: 'skipped'
      reason: 'disabled' | 'not_due' | 'locked' | 'already_running' | 'unsupported'
    }
  | {
      status: 'failed'
      reasonCode: AutoBackupFailureCode
      permissionState?: AutoBackupPermissionState
    }

let activeRunPromise: Promise<AutoBackupRunResult> | null = null

export function isLocalFolderBackupSupported(): boolean {
  if (typeof window === 'undefined') return false
  if (Capacitor.isNativePlatform()) return true
  return typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
}

export function isNativeAndroidFolderBackup(): boolean {
  return Capacitor.isNativePlatform()
}

export function buildAutoBackupFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${FILE_PREFIX}${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}${FILE_SUFFIX}`
}

export function isAutoBackupDue(
  schedule: AutoBackupSchedule,
  lastSuccessAt: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (schedule === 'off') return false
  if (!lastSuccessAt) return true
  const lastMs = Date.parse(lastSuccessAt)
  if (!Number.isFinite(lastMs)) return true
  const elapsedMs = nowMs - lastMs
  const dayMs = 24 * 60 * 60 * 1000
  if (schedule === 'daily') return elapsedMs >= dayMs
  if (schedule === 'weekly') return elapsedMs >= 7 * dayMs
  return elapsedMs >= 30 * dayMs
}

export function getFilesToPrune(fileNames: string[], keepCount: number): string[] {
  const managed = fileNames
    .filter((f) => f.startsWith(FILE_PREFIX) && f.endsWith(FILE_SUFFIX))
    .sort((a, b) => b.localeCompare(a))
  return managed.slice(Math.max(1, keepCount))
}

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = () => {
      const idb = req.result
      if (!idb.objectStoreNames.contains(KEY_STORE)) {
        idb.createObjectStore(KEY_STORE)
      }
      if (!idb.objectStoreNames.contains(HANDLE_STORE)) {
        idb.createObjectStore(HANDLE_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbPut(storeName: string, key: string, value: unknown): Promise<void> {
  const idb = await openBackupDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(storeName, 'readwrite')
      tx.objectStore(storeName).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    idb.close()
  }
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  if (typeof indexedDB === 'undefined') return null
  const idb = await openBackupDb()
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = idb.transaction(storeName, 'readonly')
      const req = tx.objectStore(storeName).get(key)
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null)
      req.onerror = () => reject(req.error)
    })
  } finally {
    idb.close()
  }
}

async function idbClear(storeName: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const idb = await openBackupDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(storeName, 'readwrite')
      tx.objectStore(storeName).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    idb.close()
  }
}

/**
 * Derives a non-extractable AES-256-GCM CryptoKey once from `passphrase`,
 * persists `{ userId, key, salt, iterations }` in IndexedDB, and discards `passphrase`.
 */
export async function setupAutoBackupKey(
  passphrase: string,
  userId: string | null,
  iterations = BACKUP_PBKDF2_ITERATIONS,
): Promise<{ saltLength: number; iterations: number; extractable: boolean }> {
  if (passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${BACKUP_MIN_PASSPHRASE_LENGTH} characters`)
  }
  const derived = await deriveBackupCryptoKey(passphrase, undefined, iterations)
  const record: StoredAutoBackupKey = {
    userId,
    key: derived.key,
    salt: derived.salt,
    iterations: derived.iterations,
    createdAt: new Date().toISOString(),
  }
  await idbPut(KEY_STORE, KEY_SLOT, record)
  useAutoBackupStore.getState().setKeyConfigured(true, userId)
  return {
    saltLength: derived.salt.byteLength,
    iterations: derived.iterations,
    extractable: derived.key.extractable,
  }
}

export async function loadAutoBackupKey(
  expectedUserId?: string | null,
): Promise<StoredAutoBackupKey | null> {
  const record = await idbGet<StoredAutoBackupKey>(KEY_STORE, KEY_SLOT)
  if (!record) return null
  if (expectedUserId && record.userId && record.userId !== expectedUserId) {
    await clearAutoBackupKey('account_switch')
    return null
  }
  return record
}

/**
 * Deletes the stored non-extractable CryptoKey, salt, folder handle, and store metadata.
 * Called on sign-out, account switch, account deletion, and explicit user disable/reset.
 */
export async function clearAutoBackupKey(
  reason?: 'sign_out' | 'account_switch' | 'deleted' | 'manual',
): Promise<void> {
  await Promise.all([
    idbClear(KEY_STORE).catch(() => {}),
    idbClear(HANDLE_STORE).catch(() => {}),
  ])
  useAutoBackupStore.getState().clearKeyMetadata(reason)
}

export async function saveFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  await idbPut(HANDLE_STORE, HANDLE_SLOT, handle)
}

export async function getSavedFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  return idbGet<FileSystemDirectoryHandle>(HANDLE_STORE, HANDLE_SLOT)
}

export async function pickBackupFolder(): Promise<string | null> {
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
  }
  if (!win.showDirectoryPicker) return null
  const handle = await win.showDirectoryPicker({ mode: 'readwrite' })
  await saveFolderHandle(handle)
  useAutoBackupStore.getState().setFolderName(handle.name)
  useAutoBackupStore.getState().setPermissionState('granted')
  return handle.name
}

type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>
  requestPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>
}

export async function reRequestFolderPermission(): Promise<AutoBackupPermissionState> {
  if (Capacitor.isNativePlatform()) {
    try {
      const status = await Filesystem.requestPermissions()
      const state: AutoBackupPermissionState =
        status.publicStorage === 'granted' ? 'granted' : 'denied'
      useAutoBackupStore.getState().setPermissionState(state)
      return state
    } catch {
      useAutoBackupStore.getState().setPermissionState('denied')
      return 'denied'
    }
  }
  const handle = (await getSavedFolderHandle()) as PermissionCapableHandle | null
  if (!handle) {
    useAutoBackupStore.getState().setPermissionState('denied')
    return 'denied'
  }
  if (!handle.requestPermission) {
    useAutoBackupStore.getState().setPermissionState('granted')
    return 'granted'
  }
  try {
    const result = await handle.requestPermission({ mode: 'readwrite' })
    useAutoBackupStore.getState().setPermissionState(result)
    return result
  } catch {
    useAutoBackupStore.getState().setPermissionState('denied')
    return 'denied'
  }
}

export function createFsaFolderAdapter(handle: FileSystemDirectoryHandle): AutoBackupFolderAdapter {
  const permHandle = handle as PermissionCapableHandle
  return {
    async checkPermission(requestIfNeeded) {
      let state: AutoBackupPermissionState = 'granted'
      if (permHandle.queryPermission) {
        state = await permHandle.queryPermission({ mode: 'readwrite' })
      }
      if (state !== 'granted' && requestIfNeeded && permHandle.requestPermission) {
        try {
          state = await permHandle.requestPermission({ mode: 'readwrite' })
        } catch {
          // User gesture missing or user dismissed prompt
        }
      }
      return state
    },
    async writeFile(fileName, content) {
      const fileHandle = await handle.getFileHandle(fileName, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(content)
      await writable.close()
    },
    async readFile(fileName) {
      const fileHandle = await handle.getFileHandle(fileName)
      const file = await fileHandle.getFile()
      return file.text()
    },
    async listFiles() {
      const names: string[] = []
      const iterable = handle as unknown as { keys?: () => AsyncIterableIterator<string> }
      if (iterable.keys) {
        for await (const key of iterable.keys()) {
          names.push(key)
        }
      }
      return names
    },
    async deleteFile(fileName) {
      await handle.removeEntry(fileName)
    },
  }
}

export function createAndroidFolderAdapter(): AutoBackupFolderAdapter {
  return {
    async checkPermission(requestIfNeeded) {
      try {
        const perm = await Filesystem.checkPermissions()
        if (perm.publicStorage === 'granted') return 'granted'
        if (requestIfNeeded) {
          const req = await Filesystem.requestPermissions()
          return req.publicStorage === 'granted' ? 'granted' : 'denied'
        }
        // Directory.Documents on Android 10+ works with scoped app access without broad permission
        return 'granted'
      } catch {
        return 'denied'
      }
    },
    async writeFile(fileName, content) {
      await Filesystem.writeFile({
        path: `${ANDROID_DIR}/${fileName}`,
        data: content,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      })
    },
    async readFile(fileName) {
      const res = await Filesystem.readFile({
        path: `${ANDROID_DIR}/${fileName}`,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
      })
      return typeof res.data === 'string' ? res.data : await res.data.text()
    },
    async listFiles() {
      try {
        const listing = await Filesystem.readdir({
          path: ANDROID_DIR,
          directory: Directory.Documents,
        })
        return listing.files.map((f) => (typeof f === 'string' ? f : f.name))
      } catch {
        return []
      }
    },
    async deleteFile(fileName) {
      await Filesystem.deleteFile({
        path: `${ANDROID_DIR}/${fileName}`,
        directory: Directory.Documents,
      })
    },
  }
}

async function resolveDefaultAdapter(): Promise<AutoBackupFolderAdapter | null> {
  if (Capacitor.isNativePlatform()) {
    return createAndroidFolderAdapter()
  }
  const handle = await getSavedFolderHandle()
  if (!handle) return null
  return createFsaFolderAdapter(handle)
}

/**
 * Verifies a written `.sanchay.enc` file by decrypting it with the non-extractable
 * CryptoKey and confirming it parses as a valid Sanchay v2 backup envelope.
 */
export async function verifyWrittenBackup(
  expectedCiphertext: string,
  readBackText: string,
  key: CryptoKey,
): Promise<void> {
  if (!readBackText || readBackText !== expectedCiphertext) {
    throw new Error('Written backup verification failed: file contents do not match')
  }
  const plaintext = await decryptWithCryptoKey(readBackText, key)
  const parsed = JSON.parse(plaintext) as { format?: string; version?: number }
  if (!parsed || parsed.format !== 'sanchay-backup' || typeof parsed.version !== 'number') {
    throw new Error('Written backup verification failed: invalid backup payload')
  }
}

export interface RunAutoBackupOptions {
  trigger: 'start' | 'resume' | 'manual'
  userId?: string | null
  isLocked: boolean
  isAppLockReady?: boolean
  now?: Date
  /** Optional test/override folder adapter */
  adapter?: AutoBackupFolderAdapter | null
  /** Optional test override for capability check */
  forceSupported?: boolean
}

async function executeAutoBackup(options: RunAutoBackupOptions): Promise<AutoBackupRunResult> {
  const store = useAutoBackupStore.getState()
  const {
    trigger,
    userId = null,
    isLocked,
    isAppLockReady = true,
    now = new Date(),
    forceSupported = false,
  } = options

  if (!forceSupported && !isLocalFolderBackupSupported()) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  if (!isAppLockReady || isLocked) {
    return { status: 'skipped', reason: 'locked' }
  }
  if (trigger !== 'manual') {
    if (!store.enabled) {
      return { status: 'skipped', reason: 'disabled' }
    }
    if (!isAutoBackupDue(store.schedule, store.lastSuccessAt, now.getTime())) {
      return { status: 'skipped', reason: 'not_due' }
    }
  }

  const keyRecord = await loadAutoBackupKey(userId)
  if (!keyRecord) {
    store.recordFailure('key_missing')
    return { status: 'failed', reasonCode: 'key_missing' }
  }

  const adapter = options.adapter !== undefined ? options.adapter : await resolveDefaultAdapter()
  if (!adapter) {
    store.setPermissionState('denied')
    store.recordFailure('folder_missing')
    return { status: 'failed', reasonCode: 'folder_missing', permissionState: 'denied' }
  }

  // Always check permission; ask again when lost and record failure if not granted.
  const permState = await adapter.checkPermission(true)
  store.setPermissionState(permState)
  if (permState !== 'granted') {
    store.recordFailure('permission_lost')
    return { status: 'failed', reasonCode: 'permission_lost', permissionState: permState }
  }

  const fileName = buildAutoBackupFileName(now)
  let encryptedText: string
  try {
    encryptedText = await createEncryptedBackupWithKey(
      keyRecord.key,
      keyRecord.salt,
      keyRecord.iterations,
    )
    await adapter.writeFile(fileName, encryptedText)
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (/permission|notallowed|denied/i.test(msg)) {
      store.setPermissionState('denied')
      store.recordFailure('permission_lost')
      return { status: 'failed', reasonCode: 'permission_lost', permissionState: 'denied' }
    }
    store.recordFailure('write_failed')
    return { status: 'failed', reasonCode: 'write_failed' }
  }

  // Verify the newly written file BEFORE deleting any older backups.
  try {
    const readBack = await adapter.readFile(fileName)
    await verifyWrittenBackup(encryptedText, readBack, keyRecord.key)
  } catch {
    store.recordFailure('verification_failed')
    // Remove only the corrupt newly written file if possible; NEVER prune older backups.
    await adapter.deleteFile(fileName).catch(() => {})
    return { status: 'failed', reasonCode: 'verification_failed' }
  }

  // Verification succeeded — safe to prune old managed copies beyond keepCount.
  const pruned: string[] = []
  try {
    const names = await adapter.listFiles()
    const toDelete = getFilesToPrune(names, store.keepCount)
    for (const oldName of toDelete) {
      if (oldName === fileName) continue
      await adapter.deleteFile(oldName)
      pruned.push(oldName)
    }
  } catch {
    // Pruning error must not turn a verified backup into a lost backup.
  }

  const createdAt = now.toISOString()
  const sizeBytes = new TextEncoder().encode(encryptedText).byteLength
  store.recordSuccess({ fileName, createdAt, sizeBytes })

  return {
    status: 'success',
    fileName,
    createdAt,
    sizeBytes,
    pruned,
  }
}

/**
 * Single-flight runner: guarantees no overlapping backup executions.
 */
export function runAutoBackupOnce(options: RunAutoBackupOptions): Promise<AutoBackupRunResult> {
  if (activeRunPromise) {
    return Promise.resolve({ status: 'skipped', reason: 'already_running' })
  }
  const promise = executeAutoBackup(options).finally(() => {
    activeRunPromise = null
  })
  activeRunPromise = promise
  return promise
}

/** Test-only helper to inspect/reset single-flight state if needed */
export function isAutoBackupRunning(): boolean {
  return activeRunPromise !== null
}
