/**
 * ui/useBackClose.ts — LIFO overlay stack for hardware/browser Back button (P1-G).
 *
 * When an overlay opens, registers itself on a shared LIFO stack and pushes a
 * keyed history state sentinel. Programmatic closes (e.g., clicking "Set" on a
 * nested TimeInput modal inside QuickAddModal) suppress the resulting async
 * `popstate` so underlying parent modals stay open.
 */

import { useEffect, useRef } from 'react'

interface OverlayEntry {
  id: number
  onClose: () => void
  pushedHref: string
}

let ignoreExitGuardUntil = 0
let skipNextOverlayPop = false
let nextOverlayId = 1
const overlayStack: OverlayEntry[] = []
let pendingProgrammaticBacks = 0
let pendingResetTimer: number | null = null
let globalListenerAttached = false

export function markProgrammaticOverlayClose() {
  ignoreExitGuardUntil = Date.now() + 350
}

/**
 * Call right before closing an overlay alongside route navigation so cleanup does not
 * issue an asynchronous `window.history.back()` that races the new route transition.
 */
export function markNavigationOverlayClose() {
  skipNextOverlayPop = true
  markProgrammaticOverlayClose()
}

export function shouldIgnoreExitGuardPopstate(): boolean {
  return Date.now() < ignoreExitGuardUntil || overlayStack.length > 0
}

export function hasOpenOverlays(): boolean {
  return overlayStack.length > 0
}

export function isTopOverlay(id: number): boolean {
  return overlayStack.length > 0 && overlayStack[overlayStack.length - 1]?.id === id
}

export function resetBackCloseForTests() {
  overlayStack.length = 0
  pendingProgrammaticBacks = 0
  ignoreExitGuardUntil = 0
  skipNextOverlayPop = false
  if (pendingResetTimer !== null) {
    window.clearTimeout(pendingResetTimer)
    pendingResetTimer = null
  }
  syncGlobalPopStateListener()
}

function handleGlobalPopState() {
  if (pendingProgrammaticBacks > 0) {
    pendingProgrammaticBacks -= 1
    if (pendingProgrammaticBacks === 0 && pendingResetTimer !== null) {
      window.clearTimeout(pendingResetTimer)
      pendingResetTimer = null
    }
    return
  }

  const top = overlayStack.pop()
  if (top) {
    markProgrammaticOverlayClose()
    top.onClose()
  }
}

function syncGlobalPopStateListener() {
  if (typeof window === 'undefined') return
  if (overlayStack.length > 0 && !globalListenerAttached) {
    window.addEventListener('popstate', handleGlobalPopState)
    globalListenerAttached = true
  } else if (overlayStack.length === 0 && globalListenerAttached && pendingProgrammaticBacks === 0) {
    window.removeEventListener('popstate', handleGlobalPopState)
    globalListenerAttached = false
  }
}

function schedulePendingBackReset() {
  if (typeof window === 'undefined') return
  if (pendingResetTimer !== null) {
    window.clearTimeout(pendingResetTimer)
  }
  pendingResetTimer = window.setTimeout(() => {
    pendingProgrammaticBacks = 0
    pendingResetTimer = null
    syncGlobalPopStateListener()
  }, 1000)
}

export function useBackClose(isOpen: boolean, onClose: () => void): { overlayId: number } {
  const overlayIdRef = useRef<number | null>(null)
  if (overlayIdRef.current === null) {
    overlayIdRef.current = nextOverlayId++
  }
  const overlayId = overlayIdRef.current

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isOpen) return

    const pushedHref = window.location.href
    const entry: OverlayEntry = {
      id: overlayId,
      onClose: () => onCloseRef.current(),
      pushedHref,
    }
    overlayStack.push(entry)
    syncGlobalPopStateListener()

    window.history.pushState(
      { ...window.history.state, overlayCloseSentinel: true, overlayId },
      '',
    )

    return () => {
      const idx = overlayStack.findIndex((item) => item.id === overlayId)
      const wasSkippedByNavigation = skipNextOverlayPop
      skipNextOverlayPop = false
      if (idx !== -1) {
        const [removed] = overlayStack.splice(idx, 1)
        const state = window.history.state as
          | { overlayCloseSentinel?: boolean; overlayId?: number }
          | null
        const sameHref = removed ? window.location.href === removed.pushedHref : false
        if (
          !wasSkippedByNavigation &&
          sameHref &&
          state?.overlayCloseSentinel &&
          state.overlayId === overlayId
        ) {
          pendingProgrammaticBacks += 1
          schedulePendingBackReset()
          markProgrammaticOverlayClose()
          window.history.back()
        }
      }
      syncGlobalPopStateListener()
    }
  }, [isOpen, overlayId])

  return { overlayId }
}
