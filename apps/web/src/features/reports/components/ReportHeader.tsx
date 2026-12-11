import React, { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Printer } from 'lucide-react'
import { Button, useScrollDirection } from '../../../ui'
import { cn } from '../../../lib/cn'

interface ReportHeaderProps {
  rightElement?: React.ReactNode | undefined
}

export function ReportHeader({ rightElement }: ReportHeaderProps) {
  const { t } = useTranslation()
  const location = useLocation()
  const { isHidden } = useScrollDirection('main-content')
  const activeTabRef = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    const el = activeTabRef.current
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }, [location.pathname])

  const tabs = [
    { path: '/reports/summary', label: t('reports.summaryTab', 'Summary') },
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
      className={cn(
        'sticky top-0 z-20 -mx-3 sm:mx-0 px-3 sm:px-0 py-2 bg-surface/95 backdrop-blur-md flex items-center justify-between gap-2 pb-2.5 border-b border-border transition-transform duration-200 motion-reduce:transition-none will-change-transform',
        isHidden ? '-translate-y-full pointer-events-none md:translate-y-0 md:pointer-events-auto' : 'translate-y-0',
      )}
    >
      <div className="flex-1 min-w-0 overflow-x-auto no-scrollbar -mx-1 px-1">
        <nav
          className="inline-flex p-1 bg-surface-overlay rounded-lg border border-border gap-1"
          aria-label="Report navigation"
        >
          {tabs.map((tab) => {
            const isActive = location.pathname === tab.path
            return (
              <Link
                key={tab.path}
                to={tab.path}
                ref={isActive ? activeTabRef : undefined}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-muted hover:text-text hover:bg-surface-elevated/70'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                {tab.label}
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {rightElement}
        <Button
          variant="outline"
          size="sm"
          onClick={() => window.print()}
          className="print:hidden w-9 h-9 p-0 sm:w-auto sm:h-8 sm:px-2.5 text-xs shrink-0"
          aria-label={t('reports.print', 'Print Report')}
        >
          <Printer size={14} />
          <span className="hidden sm:inline">{t('reports.print', 'Print Report')}</span>
        </Button>
      </div>
    </div>
  )
}
