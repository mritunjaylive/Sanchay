import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PiggyBank, Receipt, Target, Landmark } from 'lucide-react'
import { cn } from '../../../lib/cn'

interface PlanHeaderProps {
  rightElement?: React.ReactNode
}

export function PlanHeader({ rightElement }: PlanHeaderProps) {
  const { t } = useTranslation()
  const location = useLocation()

  const tabs = [
    { path: '/budgets', label: t('nav.budgets', 'Budgets'), icon: PiggyBank },
    { path: '/bills', label: t('nav.bills', 'Bills'), icon: Receipt },
    { path: '/goals', label: t('nav.goals', 'Goals'), icon: Target },
    { path: '/loans', label: t('nav.loans', 'Loans'), icon: Landmark },
  ]

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-border">
      <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
        <nav
          aria-label="Plan navigation"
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
                  'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-muted hover:text-text hover:bg-surface-elevated/70',
                )}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>

      {rightElement && (
        <div className="flex items-center gap-2 shrink-0">{rightElement}</div>
      )}
    </div>
  )
}
