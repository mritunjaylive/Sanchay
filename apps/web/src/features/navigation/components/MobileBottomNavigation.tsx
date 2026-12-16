import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { lightTap } from '../../../lib/haptics'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { MOBILE_BOTTOM_TABS, type NavItem } from '../config/navigationConfig'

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

  // Keep `replace` on dock tabs intentionally so switching tabs never stacks history entries;
  // hardware Back from any dock tab therefore steps directly to the user's start screen in 1 press.
  return (
    <NavLink
      to={to}
      replace
      onClick={() => lightTap()}
      className={({ isActive }) => {
        const active = forceActive ?? isActive
        return cn(
          'w-full flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl touch-target transition-all active:scale-[0.98]',
          active ? 'text-primary font-semibold' : 'text-text-muted hover:text-text',
        )
      }}
    >
      {({ isActive }) => {
        const active = forceActive ?? isActive
        return (
          <>
            <span
              className={cn(
                'px-3 py-1 rounded-full transition-colors duration-200 flex items-center justify-center',
                active ? 'bg-primary/15 text-primary' : 'text-text-muted',
              )}
            >
              <Icon size={22} aria-hidden="true" />
            </span>
            <span className="text-xs font-medium leading-tight">{label}</span>
          </>
        )
      }}
    </NavLink>
  )
}

export function MobileBottomNavigation({ hideTabBar = false }: MobileBottomNavigationProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const startScreen = useSettingsStore((s) => s.startScreen)

  if (hideTabBar) return null

  const [dailyTab, statsTab, budgetTab, accountsTab] = MOBILE_BOTTOM_TABS
  if (!dailyTab || !statsTab || !budgetTab || !accountsTab) return null

  const dailyTo = startScreen === 'daily' ? '/' : dailyTab.to

  return (
    <nav
      aria-label={t('nav.mainNavigation', 'Main navigation')}
      className="md:hidden fixed inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 glass rounded-3xl shadow-xl"
    >
      <div className="grid grid-cols-5 items-center justify-items-center h-16 px-1">
        <TabBarItem
          item={dailyTab}
          to={dailyTo}
          forceActive={dailyTab.matchFn?.(pathname, startScreen) ?? false}
        />
        <TabBarItem
          item={statsTab}
          to={statsTab.to}
          forceActive={statsTab.matchFn?.(pathname, startScreen) ?? false}
        />

        {/* Center Material 3D Pill FAB */}
        <button
          type="button"
          onClick={() => {
            lightTap()
            navigate('/transactions/new')
          }}
          aria-label={t('transactions.addTransaction', 'Add Transaction')}
          className="w-12 h-12 rounded-2xl flex items-center justify-center bg-gradient-to-b from-primary to-primary/85 text-primary-foreground shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_4px_10px_hsl(var(--color-primary)/0.28)] hover:brightness-110 active:translate-y-0.5 active:scale-95 transition-all duration-150 shrink-0"
        >
          <Plus size={22} strokeWidth={2.5} aria-hidden="true" />
        </button>

        <TabBarItem
          item={budgetTab}
          to={budgetTab.to}
          forceActive={budgetTab.matchFn?.(pathname, startScreen) ?? false}
        />
        <TabBarItem
          item={accountsTab}
          to={accountsTab.to}
          forceActive={accountsTab.matchFn?.(pathname, startScreen) ?? false}
        />
      </div>
    </nav>
  )
}
