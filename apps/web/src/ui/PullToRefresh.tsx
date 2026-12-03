import React, { useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/cn'
import { lightTap, mediumTap } from '../lib/haptics'

export interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void
  children: React.ReactNode
  className?: string
}

const TRIGGER_THRESHOLD = 56
const MAX_PULL = 80

export function PullToRefresh({ onRefresh, children, className }: PullToRefreshProps) {
  const { t } = useTranslation()
  const [pullDistance, setPullDistance] = useState(0)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const startRef = useRef<{ x: number; y: number } | null>(null)
  const pullingRef = useRef(false)
  const thresholdCrossedRef = useRef(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  const getScrollTop = (): number => {
    const main = typeof document !== 'undefined' ? document.getElementById('main-content') : null
    if (main) return main.scrollTop
    return wrapperRef.current?.scrollTop ?? window.scrollY ?? 0
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isRefreshing || e.touches.length !== 1) return
    if (getScrollTop() > 2) return
    const touch = e.touches[0]
    if (!touch) return
    startRef.current = { x: touch.clientX, y: touch.clientY }
    pullingRef.current = false
    thresholdCrossedRef.current = false
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = startRef.current
    if (!start || isRefreshing || e.touches.length !== 1) return
    const touch = e.touches[0]
    if (!touch) return

    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y

    if (!pullingRef.current) {
      if (dy <= 6 || getScrollTop() > 2) {
        if (dy < -6 || Math.abs(dx) > Math.abs(dy)) {
          startRef.current = null
        }
        return
      }
      if (Math.abs(dy) > Math.abs(dx) * 1.25) {
        pullingRef.current = true
      } else {
        startRef.current = null
        return
      }
    }

    const damped = Math.min(MAX_PULL, Math.max(0, dy * 0.45))
    setPullDistance(damped)

    if (damped >= TRIGGER_THRESHOLD && !thresholdCrossedRef.current) {
      thresholdCrossedRef.current = true
      mediumTap()
    } else if (damped < TRIGGER_THRESHOLD && thresholdCrossedRef.current) {
      thresholdCrossedRef.current = false
    }
  }

  const handleTouchEnd = async () => {
    const shouldRefresh = pullingRef.current && pullDistance >= TRIGGER_THRESHOLD && !isRefreshing
    startRef.current = null
    pullingRef.current = false
    thresholdCrossedRef.current = false

    if (!shouldRefresh) {
      setPullDistance(0)
      return
    }

    lightTap()
    setIsRefreshing(true)
    setPullDistance(TRIGGER_THRESHOLD - 8)
    try {
      await onRefresh()
    } finally {
      setIsRefreshing(false)
      setPullDistance(0)
    }
  }

  const showIndicator = pullDistance > 4 || isRefreshing

  return (
    <div
      ref={wrapperRef}
      className={cn('relative', className)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
      onTouchCancel={() => {
        startRef.current = null
        pullingRef.current = false
        setPullDistance(0)
      }}
    >
      {showIndicator && (
        <div
          className="flex items-center justify-center gap-2 overflow-hidden text-xs font-medium text-text-muted transition-[height] duration-150"
          style={{ height: `${Math.round(pullDistance)}px` }}
          aria-live="polite"
        >
          <RefreshCw
            size={15}
            className={cn(
              'text-primary transition-transform',
              isRefreshing && 'animate-spin',
              !isRefreshing && pullDistance >= TRIGGER_THRESHOLD && 'rotate-180',
            )}
          />
          <span>
            {isRefreshing
              ? t('common.syncing', 'Syncing…')
              : pullDistance >= TRIGGER_THRESHOLD
              ? t('common.releaseToSync', 'Release to sync')
              : t('common.pullToSync', 'Pull down to sync')}
          </span>
        </div>
      )}
      {children}
    </div>
  )
}
