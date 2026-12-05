/**
 * ui/useBackClose.ts — Closes overlays on hardware/browser Back button (P1-G).
 *
 * When an overlay opens, pushes a history state sentinel.
 * When user hits Back (popstate), closes the overlay instead of navigating away.
 */

import { useEffect, useRef } from 'react'

let ignoreExitGuardUntil = 0
let activeOverlayCount = 0

export function markProgrammaticOverlayClose() {
  ignoreExitGuardUntil = Date.now() + 350
}

export function shouldIgnoreExitGuardPopstate(): boolean {
  return Date.now() < ignoreExitGuardUntil || activeOverlayCount > 0
}

export function useBackClose(isOpen: boolean, onClose: () => void) {
  const isPushedRef = useRef(false)
  const mountedRef = useRef(true)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (isPushedRef.current) {
        isPushedRef.current = false
        activeOverlayCount = Math.max(0, activeOverlayCount - 1)
      }
    }
  }, [])

  useEffect(() => {
    if (!isOpen) {
      if (isPushedRef.current) {
        isPushedRef.current = false
        activeOverlayCount = Math.max(0, activeOverlayCount - 1)
        if (window.history.state?.overlayCloseSentinel) {
          markProgrammaticOverlayClose()
          window.history.back()
        }
      }
      return
    }

    // Modal just opened: push history sentinel
    window.history.pushState({ ...window.history.state, overlayCloseSentinel: true }, '')
    isPushedRef.current = true
    activeOverlayCount++

    const handlePopState = () => {
      if (isPushedRef.current) {
        isPushedRef.current = false
        activeOverlayCount = Math.max(0, activeOverlayCount - 1)
        markProgrammaticOverlayClose()
        onCloseRef.current()
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [isOpen])
}
