import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LayoutGrid, Plus } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { lightTap } from '../../../lib/haptics'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { MOBILE_BOTTOM_TABS, type NavItem } from '../config/navigationConfig'
import { MobileMoreSheet } from './MobileMoreSheet'

export interface MobileBottomNavigationProps {
  hideTabBar?: boolean
}

interface TabBarItemProps {
  item: NavItem
  to: string
  forceActive?: boolean
}

function TabBarItem({ item, to, forceActive }: TabBarItemProps) {
  const { t } = useTranslation()
  const Icon = item.icon
  const label = t(item.titleKey, item.defaultLabel)

  // Keep `replace` on dock tabs so switching tabs never stacks history entries.
  return (
    <NavLink
      to={to}
      replace
      onClick={() => lightTap()}
      className={({ isActive }) => {
        const active = forceActive ?? isActive
        return cn(
          'w-full h-12 flex flex-col items-center justify-center gap-0.5 rounded-[16px] touch-target transition-all active:scale-[0.97]',
          active
            ? 'bg-balance-panel text-balance-panel-foreground dark:bg-primary-text dark:text-highlight-foreground font-semibold'
            : 'text-text-muted hover:text-text',
        )
      }}
    >
      <Icon size={20} aria-hidden="true" />
      <span className="text-xs font-medium leading-tight truncate max-w-full">
        {label}
      </span>
    </NavLink>
  )
}

export function MobileBottomNavigation({ hideTabBar = false }: MobileBottomNavigationProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const startScreen = useSettingsStore((s) => s.startScreen)
  const [isMoreOpen, setIsMoreOpen] = useState(false)

  useEffect(() => {
    setIsMoreOpen(false)
  }, [pathname])

  if (hideTabBar) return null

  const [homeTab, statsTab, accountsTab] = MOBILE_BOTTOM_TABS
  if (!homeTab || !statsTab || !accountsTab) return null

  const homeTo = startScreen === 'home' ? '/' : homeTab.to
  const isMoreRoute =
    pathname.startsWith('/budgets') ||
    pathname.startsWith('/bills') ||
    pathname.startsWith('/goals') ||
    pathname.startsWith('/loans') ||
    pathname.startsWith('/people') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/categories') ||
    pathname.startsWith('/help') ||
    pathname.startsWith('/transactions/trash')

  return (
    <>
      <nav
        aria-label={t('nav.mainNavigation', 'Main navigation')}
        className="md:hidden fixed inset-x-1.5 min-[360px]:inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 glass rounded-[24px] shadow-xl"
      >
        <div className="grid grid-cols-5 items-center gap-0.5 min-[360px]:gap-1 h-16 px-1 min-[360px]:px-1.5">
          <TabBarItem
            item={homeTab}
            to={homeTo}
            forceActive={homeTab.matchFn?.(pathname, startScreen) ?? false}
          />
          <TabBarItem
            item={statsTab}
            to={statsTab.to}
            forceActive={statsTab.matchFn?.(pathname, startScreen) ?? false}
          />

          {/* Center Add Button (neutral surface, 2px teal border, soft raised shadow) */}
          <button
            type="button"
            onClick={() => {
              lightTap()
              navigate('/transactions/new')
            }}
            data-testid="mobile-dock-add-btn"
            aria-label={t('transactions.addTransaction', 'Add Transaction')}
            className="w-full h-12 rounded-[16px] flex flex-col items-center justify-center gap-0.5 bg-surface-elevated border-2 border-primary text-primary shadow-md hover:bg-surface-overlay/60 active:scale-95 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Plus size={20} strokeWidth={2.5} aria-hidden="true" />
            <span className="text-xs font-semibold leading-tight">
              {t('nav.add', 'Add')}
            </span>
          </button>

          <TabBarItem
            item={accountsTab}
            to={accountsTab.to}
            forceActive={accountsTab.matchFn?.(pathname, startScreen) ?? false}
          />

          <button
            type="button"
            onClick={() => {
              lightTap()
              setIsMoreOpen(true)
            }}
            aria-expanded={isMoreOpen}
            aria-haspopup="dialog"
            data-testid="mobile-dock-more-btn"
            className={cn(
              'w-full h-12 flex flex-col items-center justify-center gap-0.5 rounded-[16px] touch-target transition-all active:scale-[0.97]',
              isMoreOpen || isMoreRoute
                ? 'bg-balance-panel text-balance-panel-foreground dark:bg-primary-text dark:text-highlight-foreground font-semibold'
                : 'text-text-muted hover:text-text',
            )}
          >
            <LayoutGrid size={20} aria-hidden="true" />
            <span className="text-xs font-medium leading-tight truncate max-w-full">
              {t('nav.more', 'More')}
            </span>
          </button>
        </div>
      </nav>

      <MobileMoreSheet isOpen={isMoreOpen} onClose={() => setIsMoreOpen(false)} />
    </>
  )
}
