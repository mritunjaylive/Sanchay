import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Printer } from 'lucide-react'
import { Button, useScrollDirection } from '../../../ui'
import { cn } from '../../../lib/cn'

interface ReportHeaderProps {
  rightElement?: React.ReactNode | undefined
}

export function ReportPrintButton({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => window.print()}
      className={cn(
        'print:hidden min-h-[44px] min-w-[44px] sm:min-h-0 sm:w-auto sm:h-9 p-0 sm:px-2.5 text-xs shrink-0',
        className,
      )}
      aria-label={t('reports.print', 'Print Report')}
      title={t('reports.print', 'Print Report')}
    >
      <Printer size={15} aria-hidden="true" />
      <span className="hidden sm:inline">{t('reports.print', 'Print Report')}</span>
    </Button>
  )
}

export function ReportHeader({ rightElement }: ReportHeaderProps) {
  const { t } = useTranslation()
  const location = useLocation()
  const { isHidden } = useScrollDirection('main-content')
  const scrollRef = useRef<HTMLElement>(null)
  const activeTabRef = useRef<HTMLAnchorElement>(null)
  const [fades, setFades] = useState({ left: false, right: false })

  const updateFades = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setFades((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
  }, [])

  useEffect(() => {
    const tab = activeTabRef.current
    if (tab && typeof tab.scrollIntoView === 'function') {
      tab.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' })
    }
    updateFades()
  }, [location.pathname, updateFades])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    updateFades()
    const ro = new ResizeObserver(updateFades)
    ro.observe(el)
    return () => ro.disconnect()
  }, [updateFades])

  const tabs = [
    { path: '/reports/summary', label: t('reports.summaryTab', 'Summary') },
    { path: '/reports/recap', label: t('reports.recapTab', 'Recap') },
    { path: '/reports/categories', label: t('reports.categoriesTab', 'Categories') },
    { path: '/reports/description', label: t('reports.descriptionTab', 'Description') },
    { path: '/reports/trends', label: t('reports.trendsTab', 'Trends') },
    { path: '/reports/net-worth', label: t('reports.netWorthTab', 'Net Worth') },
    { path: '/reports/budget', label: t('reports.budgetVsActualTab', 'Budget vs Actual') },
    { path: '/reports/forecast', label: t('reports.forecastTab', 'Forecast') },
    { path: '/reports/cashback', label: t('reports.cashbackTab', 'Cashback ROI') },
  ]

  return (
    <div
      data-testid="report-sticky-header"
      className={cn(
        'sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-7 -mt-2.5 sm:-mt-4 px-3 sm:px-5 lg:px-7 py-2 glass-bar flex items-center justify-between gap-2 transition-transform duration-200 motion-reduce:transition-none will-change-transform',
        isHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0',
      )}
    >
      <div
        data-testid="report-tabs-track"
        className="relative flex-1 min-w-0 rounded-xl border border-border bg-surface-overlay/85 p-1 overflow-hidden"
      >
        <nav
          ref={scrollRef}
          onScroll={updateFades}
          className="flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth"
          aria-label="Report navigation"
        >
          {tabs.map((tab) => {
            const isActive = location.pathname === tab.path
            return (
              <Link
                key={tab.path}
                to={tab.path}
                ref={isActive ? activeTabRef : undefined}
                className={cn(
                  'px-3 py-1.5 min-h-[44px] md:min-h-[38px] inline-flex items-center text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-text-muted hover:text-text hover:bg-surface-elevated/70',
                )}
                aria-current={isActive ? 'page' : undefined}
              >
                {tab.label}
              </Link>
            )
          })}
        </nav>

        <div
          aria-hidden="true"
          data-testid="report-tabs-fade-left"
          className={cn(
            'pointer-events-none absolute inset-y-1 left-1 w-6 rounded-l-lg bg-gradient-to-r from-surface-overlay via-surface-overlay/85 to-transparent transition-opacity duration-150',
            fades.left ? 'opacity-100' : 'opacity-0',
          )}
        />
        <div
          aria-hidden="true"
          data-testid="report-tabs-fade-right"
          className={cn(
            'pointer-events-none absolute inset-y-1 right-1 w-6 rounded-r-lg bg-gradient-to-l from-surface-overlay via-surface-overlay/85 to-transparent transition-opacity duration-150',
            fades.right ? 'opacity-100' : 'opacity-0',
          )}
        />
      </div>

      {rightElement && (
        <div className="flex items-center gap-1.5 shrink-0">{rightElement}</div>
      )}
    </div>
  )
}
