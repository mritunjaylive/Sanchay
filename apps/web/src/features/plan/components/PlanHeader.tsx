import React, { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PiggyBank, Receipt, Target, Landmark } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { useScrollDirection } from '../../../ui'

interface PlanHeaderProps {
  rightElement?: React.ReactNode
}

export function PlanHeader({ rightElement }: PlanHeaderProps) {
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
    { path: '/budgets', label: t('nav.budgets', 'Budgets'), icon: PiggyBank },
    { path: '/bills', label: t('nav.bills', 'Bills'), icon: Receipt },
    { path: '/goals', label: t('nav.goals', 'Goals'), icon: Target },
    { path: '/loans', label: t('nav.loans', 'Loans'), icon: Landmark },
  ]

  return (
    <div
      data-testid="plan-sticky-header"
      className={cn(
        'sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-7 -mt-2.5 sm:-mt-4 px-3 sm:px-5 lg:px-7 py-2 glass-bar flex items-center justify-between gap-2 transition-transform duration-200 motion-reduce:transition-none will-change-transform',
        isHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0',
      )}
    >
      <div className="flex-1 min-w-0">
        <nav
          aria-label="Plan navigation"
          className="w-full sm:w-auto grid grid-cols-4 sm:inline-flex p-1 bg-surface-overlay/85 rounded-xl border border-border gap-0.5 sm:gap-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isActive = location.pathname === tab.path
            return (
              <Link
                key={tab.path}
                to={tab.path}
                ref={isActive ? activeTabRef : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'inline-flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-1.5 min-h-[44px] md:min-h-[38px] text-[13px] sm:text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-muted hover:text-text hover:bg-surface-elevated/70',
                )}
              >
                <Icon size={14} className="hidden min-[380px]:inline shrink-0" aria-hidden="true" />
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
