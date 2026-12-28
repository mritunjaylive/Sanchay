import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type AutoBackupSchedule = 'off' | 'daily' | 'weekly' | 'monthly'
export type AutoBackupKeepCount = 3 | 5 | 10
export type AutoBackupPermissionState = 'unknown' | 'granted' | 'prompt' | 'denied'
export type AutoBackupClearedReason = 'sign_out' | 'account_switch' | null
export type AutoBackupFailureCode =
  | 'key_missing'
  | 'key_setup_failed'
  | 'folder_missing'
  | 'folder_select_failed'
  | 'permission_lost'
  | 'write_failed'
  | 'verification_failed'
  | 'unknown'

export const KNOWN_AUTO_BACKUP_FAILURE_CODES = new Set<string>([
  'key_missing',
  'key_setup_failed',
  'folder_missing',
  'folder_select_failed',
  'permission_lost',
  'write_failed',
  'verification_failed',
])

export function isKnownAutoBackupFailureCode(value: unknown): value is AutoBackupFailureCode {
  return typeof value === 'string' && KNOWN_AUTO_BACKUP_FAILURE_CODES.has(value)
}

interface AutoBackupState {
  enabled: boolean
  schedule: AutoBackupSchedule
  keepCount: AutoBackupKeepCount
  folderName: string | null
  keyConfigured: boolean
  permissionState: AutoBackupPermissionState
  ownerUserId: string | null
  clearedReason: AutoBackupClearedReason
  lastSuccessAt: string | null
  lastSuccessFile: string | null
  lastSuccessBytes: number | null
  lastFailureAt: string | null
  lastFailureCode: AutoBackupFailureCode | null
  /** @deprecated Legacy plain-text failure message kept read-only for fallback detection. */
  lastFailureReason: string | null

  setEnabled: (enabled: boolean) => void
  setSchedule: (schedule: AutoBackupSchedule) => void
  setKeepCount: (keepCount: AutoBackupKeepCount) => void
  setFolderName: (folderName: string | null) => void
  setKeyConfigured: (keyConfigured: boolean, ownerUserId: string | null) => void
  setPermissionState: (state: AutoBackupPermissionState) => void
  recordSuccess: (meta: { fileName: string; createdAt: string; sizeBytes: number }) => void
  recordFailure: (code: AutoBackupFailureCode) => void
  clearKeyMetadata: (reason?: 'sign_out' | 'account_switch' | 'deleted' | 'manual') => void
}

export const useAutoBackupStore = create<AutoBackupState>()(
  persist(
    (set, get) => ({
      enabled: false,
      schedule: 'weekly',
      keepCount: 5,
      folderName: null,
      keyConfigured: false,
      permissionState: 'unknown',
      ownerUserId: null,
      clearedReason: null,
      lastSuccessAt: null,
      lastSuccessFile: null,
      lastSuccessBytes: null,
      lastFailureAt: null,
      lastFailureCode: null,
      lastFailureReason: null,

      setEnabled: (enabled) => set({ enabled }),
      setSchedule: (schedule) => set({ schedule }),
      setKeepCount: (keepCount) => set({ keepCount }),
      setFolderName: (folderName) => set({ folderName }),
      setKeyConfigured: (keyConfigured, ownerUserId) =>
        set({ keyConfigured, ownerUserId, ...(keyConfigured ? { clearedReason: null } : {}) }),
      setPermissionState: (permissionState) => set({ permissionState }),
      recordSuccess: (meta) =>
        set({
          lastSuccessAt: meta.createdAt,
          lastSuccessFile: meta.fileName,
          lastSuccessBytes: meta.sizeBytes,
          lastFailureCode: null,
          lastFailureReason: null,
          lastFailureAt: null,
          permissionState: 'granted',
        }),
      recordFailure: (code) =>
        set({
          lastFailureAt: new Date().toISOString(),
          lastFailureCode: isKnownAutoBackupFailureCode(code) ? code : 'unknown',
          lastFailureReason: null,
        }),
      clearKeyMetadata: (reason) => {
        const hadSetup = get().keyConfigured || get().enabled
        const nextReason: AutoBackupClearedReason =
          hadSetup && (reason === 'sign_out' || reason === 'account_switch')
            ? reason
            : null
        set({
          enabled: false,
          keyConfigured: false,
          ownerUserId: null,
          folderName: null,
          permissionState: 'unknown',
          clearedReason: nextReason,
        })
      },
    }),
    {
      // Non-secret config & status only — passwords, salts, and CryptoKeys are NEVER stored here.
      name: 'sanchay-auto-backup-v2',
    },
  ),
)
