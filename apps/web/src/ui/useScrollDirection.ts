import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

export interface ScrollDirectionState {
  isHidden: boolean
  isAtTop: boolean
}

const TOP_THRESHOLD_PX = 24
const HIDE_AFTER_Y_PX = 64
const HIDE_DELTA_PX = 48
const SHOW_DELTA_PX = 12

/**
 * Tracks scroll direction on `#main-content` (falling back to `window`) with hysteresis
 * so mobile sub-headers hide smoothly while scrolling down and reveal immediately on scroll up.
 */
export function useScrollDirection(scrollContainerId = 'main-content'): ScrollDirectionState {
  const { pathname } = useLocation()
  const [isHidden, setIsHidden] = useState(false)
  const [isAtTop, setIsAtTop] = useState(true)

  const lastScrollYRef = useRef(0)
  const anchorYRef = useRef(0)
  const lastDirRef = useRef<'up' | 'down' | null>(null)
  const hiddenRef = useRef(false)

  useEffect(() => {
    hiddenRef.current = false
    lastDirRef.current = null
    setIsHidden(false)

    const el = typeof document !== 'undefined' ? document.getElementById(scrollContainerId) : null
    const initialY = el ? el.scrollTop : typeof window !== 'undefined' ? window.scrollY : 0
    lastScrollYRef.current = initialY
    anchorYRef.current = initialY
    setIsAtTop(initialY < TOP_THRESHOLD_PX)
  }, [pathname, scrollContainerId])

  useEffect(() => {
    if (typeof window === 'undefined') return

    const el = document.getElementById(scrollContainerId)
    const target: HTMLElement | Window = el ?? window
    const readY = () => (el ? el.scrollTop : window.scrollY)

    const initialY = readY()
    lastScrollYRef.current = initialY
    anchorYRef.current = initialY
    setIsAtTop(initialY < TOP_THRESHOLD_PX)

    let rafId: number | null = null
    const reducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    const evaluate = () => {
      rafId = null
      const y = Math.max(0, readY())

      if (y < TOP_THRESHOLD_PX) {
        setIsAtTop(true)
        if (hiddenRef.current) {
          hiddenRef.current = false
          setIsHidden(false)
        }
        anchorYRef.current = y
        lastDirRef.current = null
        lastScrollYRef.current = y
        return
      }

      setIsAtTop(false)
      const prevY = lastScrollYRef.current

      if (y > prevY) {
        if (lastDirRef.current !== 'down') {
          lastDirRef.current = 'down'
          anchorYRef.current = prevY
        }
        if (!hiddenRef.current && y > HIDE_AFTER_Y_PX && y - anchorYRef.current >= HIDE_DELTA_PX) {
          hiddenRef.current = true
          setIsHidden(true)
        }
      } else if (y < prevY) {
        if (lastDirRef.current !== 'up') {
          lastDirRef.current = 'up'
          anchorYRef.current = prevY
        }
        if (hiddenRef.current && anchorYRef.current - y >= SHOW_DELTA_PX) {
          hiddenRef.current = false
          setIsHidden(false)
        }
      }

      lastScrollYRef.current = y
    }

    const onScroll = () => {
      if (reducedMotion) {
        evaluate()
        return
      }
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(evaluate)
    }

    target.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      target.removeEventListener('scroll', onScroll)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [scrollContainerId, pathname])

  return { isHidden, isAtTop }
}
