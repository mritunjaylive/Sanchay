import React from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { List, CalendarDays, CalendarRange, Sigma, type LucideIcon } from 'lucide-react'
import { cn } from '../../../lib/cn'

export type ActivityViewMode = 'daily' | 'monthly' | 'yearly' | 'total'

export function ActivityViewTabs() {
  const { t } = useTranslation()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const currentView = (searchParams.get('view') as ActivityViewMode | null) || 'daily'
  const isCalendar = location.pathname === '/calendar'

  const tabs: Array<{
    key: string
    to: string
    label: string
    icon: LucideIcon
    active: boolean
  }> = [
    {
      key: 'daily',
      to: '/transactions?view=daily',
      label: t('transactions.viewDaily', 'Daily'),
      icon: List,
      active: !isCalendar && currentView === 'daily',
    },
    {
      key: 'calendar',
      to: '/calendar',
      label: t('nav.calendar', 'Calendar'),
      icon: CalendarDays,
      active: isCalendar,
    },
    {
      key: 'monthly',
      to: '/transactions?view=monthly',
      label: t('transactions.viewMonthly', 'Monthly'),
      icon: CalendarRange,
      active: !isCalendar && currentView === 'monthly',
    },
    {
      key: 'yearly',
      to: '/transactions?view=yearly',
      label: t('transactions.viewYearly', 'Yearly'),
      icon: Sigma,
      active: !isCalendar && (currentView === 'yearly' || currentView === 'total'),
    },
  ]

  return (
    <nav
      aria-label="Activity view"
      className="inline-flex p-0.5 bg-surface-overlay rounded-lg border border-border gap-0.5 overflow-x-auto no-scrollbar"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon
        return (
          <Link
            key={tab.key}
            to={tab.to}
            aria-current={tab.active ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors',
              tab.active
                ? 'bg-primary text-primary-foreground shadow-2xs'
                : 'text-text-muted hover:text-text hover:bg-surface-elevated/70',
            )}
          >
            <Icon size={12} />
            <span>{tab.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
