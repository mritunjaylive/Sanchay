import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { List, CalendarDays } from 'lucide-react'
import { cn } from '../../../lib/cn'

export function ActivityViewTabs() {
  const { t } = useTranslation()
  const location = useLocation()

  const tabs = [
    { path: '/transactions', label: t('transactions.listView', 'List'), icon: List },
    { path: '/calendar', label: t('nav.calendar', 'Calendar'), icon: CalendarDays },
  ]

  return (
    <nav
      aria-label="Activity view"
      className="inline-flex p-1 bg-surface-overlay rounded-lg border border-border gap-1"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon
        const isActive = location.pathname === tab.path
        return (
          <Link
            key={tab.path}
            to={tab.path}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors',
              isActive
                ? 'bg-primary text-primary-foreground'
                : 'text-text-muted hover:text-text hover:bg-surface-elevated/70',
            )}
          >
            <Icon size={13} />
            <span>{tab.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
