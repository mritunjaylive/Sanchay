import React, { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { cn } from '../lib/cn'

export type PageWidth = 'narrow' | 'settings' | 'default' | 'wide' | 'full'

export interface PageProps {
  width?: PageWidth | undefined
  children: React.ReactNode
  className?: string | undefined
  id?: string | undefined
}

// Cap desktop content widths cleanly (~1200px workspace, 960px Settings/Help).
const WIDTH_MAP: Record<PageWidth, string> = {
  narrow: 'max-w-[960px]',
  settings: 'max-w-[960px]',
  default: 'max-w-[1200px]',
  wide: 'max-w-[1200px]',
  full: 'max-w-[1200px]',
}

export function Page({ width = 'default', children, className, id }: PageProps) {
  return (
    <div
      id={id}
      className={cn(
        'mx-auto w-full px-3 sm:px-5 lg:px-7 py-2.5 sm:py-4 space-y-3 sm:space-y-5',
        WIDTH_MAP[width],
        className,
      )}
    >
      {children}
    </div>
  )
}

export function useIsSmUp(): boolean {
  const [isSmUp, setIsSmUp] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 640px)').matches
      : true,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(min-width: 640px)')
    setIsSmUp(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setIsSmUp(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return isSmUp
}

export interface PageHeaderProps {
  title: React.ReactNode
  subtitle?: React.ReactNode | undefined
  hideTitleOnMobile?: boolean | undefined
  hideSubtitleOnMobile?: boolean | undefined
  actions?: React.ReactNode | undefined
  action?: React.ReactNode | undefined
  backTo?: string | (() => void) | undefined
  className?: string | undefined
}

export function PageHeader({
  title,
  subtitle,
  hideTitleOnMobile = false,
  hideSubtitleOnMobile = false,
  actions,
  action,
  backTo,
  className,
}: PageHeaderProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const isSmUp = useIsSmUp()
  const headerActions = actions ?? action
  const showSubtitle = Boolean(subtitle) && (!hideSubtitleOnMobile || isSmUp)

  const handleBack = () => {
    if (typeof backTo === 'function') {
      backTo()
    } else if (typeof backTo === 'string') {
      navigate(backTo)
    } else {
      if (location.key === 'default' || (window.history.state && window.history.state.idx === 0)) {
        navigate('/', { replace: true })
      } else {
        navigate(-1)
      }
    }
  }

  return (
    <header
      className={cn(
        'flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap sm:gap-4',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2 min-w-0',
          hideTitleOnMobile && !backTo
            ? 'sr-only sm:not-sr-only sm:flex-1'
            : 'flex-none max-w-full sm:flex-1',
        )}
      >
        {backTo && (
          <button
            type="button"
            onClick={handleBack}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center -ml-2 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
            aria-label="Back"
          >
            <ArrowLeft size={18} />
          </button>
        )}
        <div className="min-w-0">
          <h1
            className={cn(
              'text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-text leading-tight sm:truncate',
              hideTitleOnMobile && backTo && 'sr-only sm:not-sr-only',
            )}
          >
            {title}
          </h1>
          {showSubtitle && (
            <div className="hidden sm:block text-xs sm:text-sm text-text-muted mt-0.5 leading-snug sm:whitespace-normal">
              {subtitle}
            </div>
          )}
        </div>
      </div>

      {headerActions && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-1.5 sm:gap-2 max-w-full sm:max-w-none',
            hideTitleOnMobile && !backTo
              ? 'w-full sm:w-auto justify-between sm:justify-end'
              : 'shrink-0 ml-auto',
          )}
        >
          {headerActions}
        </div>
      )}
    </header>
  )
}
