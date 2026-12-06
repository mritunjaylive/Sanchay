import { useCallback } from 'react'
import { create } from 'zustand'

export interface ConfirmDialogOptions {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'default' | 'danger'
}

interface PendingConfirmRequest {
  options: ConfirmDialogOptions
  resolve: (confirmed: boolean) => void
}

interface ConfirmStoreState {
  queue: PendingConfirmRequest[]
  enqueue: (options: ConfirmDialogOptions) => Promise<boolean>
  resolveCurrent: (confirmed: boolean) => void
}

export const useConfirmStore = create<ConfirmStoreState>((set) => ({
  queue: [],
  enqueue: (options) =>
    new Promise<boolean>((resolve) => {
      set((state) => ({ queue: [...state.queue, { options, resolve }] }))
    }),
  resolveCurrent: (confirmed) =>
    set((state) => {
      const [current, ...rest] = state.queue
      if (current) {
        current.resolve(confirmed)
      }
      return { queue: rest }
    }),
}))

/** Imperative confirmation helper for async event handlers without native browser popups. */
export function confirmDialog(options: ConfirmDialogOptions | string): Promise<boolean> {
  const normalized: ConfirmDialogOptions =
    typeof options === 'string' ? { message: options } : options
  return useConfirmStore.getState().enqueue(normalized)
}

/** React hook wrapper returning an async confirmation launcher. */
export function useConfirm() {
  return useCallback(
    (options: ConfirmDialogOptions | string) => confirmDialog(options),
    [],
  )
}
