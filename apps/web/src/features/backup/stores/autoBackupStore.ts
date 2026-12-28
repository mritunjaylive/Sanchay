import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type AutoBackupSchedule = 'off' | 'daily' | 'weekly' | 'monthly'
export type AutoBackupKeepCount = 3 | 5 | 10
export type AutoBackupPermissionState = 'unknown' | 'granted' | 'prompt' | 'denied'
export type AutoBackupClearedReason = 'sign_out' | 'account_switch' | null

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
  lastFailureReason: string | null

  setEnabled: (enabled: boolean) => void
  setSchedule: (schedule: AutoBackupSchedule) => void
  setKeepCount: (keepCount: AutoBackupKeepCount) => void
  setFolderName: (folderName: string | null) => void
  setKeyConfigured: (keyConfigured: boolean, ownerUserId: string | null) => void
  setPermissionState: (state: AutoBackupPermissionState) => void
  recordSuccess: (meta: { fileName: string; createdAt: string; sizeBytes: number }) => void
  recordFailure: (reason: string) => void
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
          lastFailureReason: null,
          lastFailureAt: null,
          permissionState: 'granted',
        }),
      recordFailure: (reason) =>
        set({
          lastFailureAt: new Date().toISOString(),
          lastFailureReason: reason,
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
