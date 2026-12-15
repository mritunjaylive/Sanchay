import { create } from 'zustand'
import type { SyncStatus } from '@sanchay/shared'

export interface SyncErrorDetail {
  userMessage: string
  detail?: string
  code?: string
  table?: string
  httpStatus?: number
}

export interface SyncProgress {
  synced: number
  total: number
}

interface SyncState {
  status: SyncStatus
  pendingCount: number
  syncProgress: SyncProgress | null
  lastSyncAt: string | null
  lastError: string | null
  lastErrorDetail: SyncErrorDetail | null

  setStatus: (status: SyncStatus) => void
  setPendingCount: (count: number) => void
  setSyncProgress: (progress: SyncProgress | null) => void
  setLastSyncAt: (at: string | null) => void
  setLastError: (error: string | null) => void
  setLastErrorDetail: (detail: SyncErrorDetail | null) => void
}

export const useSyncStore = create<SyncState>((set) => ({
  status: 'synced',
  pendingCount: 0,
  syncProgress: null,
  lastSyncAt: null,
  lastError: null,
  lastErrorDetail: null,

  setStatus: (status) => set({ status }),
  setPendingCount: (pendingCount) => set({ pendingCount }),
  setSyncProgress: (syncProgress) => set({ syncProgress }),
  setLastSyncAt: (lastSyncAt) => set({ lastSyncAt }),
  setLastError: (lastError) => set({ lastError }),
  setLastErrorDetail: (lastErrorDetail) => set({ lastErrorDetail }),
}))
