import { useCallback, useEffect, useState, type RefObject } from 'react'

/**
 * Enables vertical mouse-wheel scrolling -> horizontal scrolling inside
 * overflow-x chip/tab strips using a native non-passive listener (Chromium
 * ignores `preventDefault()` on passive React synthetic `onWheel` handlers).
 */
export function useHorizontalScroll(
  ref: RefObject<HTMLElement | null>,
  deps: readonly unknown[] = [],
) {
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateScrollState = useCallback(() => {
    const el = ref.current
    if (!el) {
      setCanScrollLeft(false)
      setCanScrollRight(false)
      return
    }
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [ref])

  const scrollByAmount = useCallback(
    (delta: number) => {
      const el = ref.current
      if (!el) return
      if (typeof el.scrollBy === 'function') {
        el.scrollBy({ left: delta, behavior: 'smooth' })
      } else {
        el.scrollLeft += delta
      }
      window.setTimeout(updateScrollState, 180)
    },
    [ref, updateScrollState],
  )

  useEffect(() => {
    const el = ref.current
    if (!el) return

    updateScrollState()

    const onWheel = (e: WheelEvent) => {
      // Let native horizontal trackpad / shift+wheel work untouched
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.deltaY === 0) return
      const maxScroll = el.scrollWidth - el.clientWidth
      if (maxScroll <= 1) return

      const movingRight = e.deltaY > 0
      const atStart = el.scrollLeft <= 1
      const atEnd = el.scrollLeft >= maxScroll - 1
      if ((movingRight && atEnd) || (!movingRight && atStart)) {
        // Yield back to vertical page/modal scroll once at the edge
        return
      }

      e.preventDefault()
      el.scrollLeft += e.deltaY
      updateScrollState()
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('scroll', updateScrollState, { passive: true })

    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScrollState)
      ro.observe(el)
    }

    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('scroll', updateScrollState)
      ro?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, updateScrollState, ...deps])

  return { canScrollLeft, canScrollRight, updateScrollState, scrollByAmount }
}
