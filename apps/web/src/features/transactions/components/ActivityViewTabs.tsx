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
      className="w-full sm:w-auto inline-flex p-1 bg-surface-overlay rounded-xl border border-border gap-1 overflow-x-auto no-scrollbar"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon
        return (
          <Link
            key={tab.key}
            to={tab.to}
            aria-current={tab.active ? 'page' : undefined}
            className={cn(
              'min-h-[40px] flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold rounded-lg whitespace-nowrap transition-colors border-b-2',
              tab.active
                ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                : 'border-transparent text-text-muted hover:text-text hover:bg-surface-elevated/70',
            )}
          >
            <Icon size={14} />
            <span>{tab.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
