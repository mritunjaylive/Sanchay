import React, { Suspense, useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Outlet, NavLink, useLocation, useMatches, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Menu,
  X,
  Home,
  ArrowLeftRight,
  Wallet,
  Users,
  Target,
  BarChart2,
  ArrowDownToLine,
  Settings,
  Plus,
  Search,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Monitor,
  ShieldAlert,
} from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import { SyncStatusBadge } from '../features/sync/components/SyncStatusBadge'
import { useSyncStore } from '../features/sync/stores/syncStore'
const CurrencyMigrationBanner = React.lazy(() =>
  import('../features/fx/components/CurrencyMigrationGate').then((m) => ({
    default: m.CurrencyMigrationBanner,
  })),
)
import { useAuthStore } from '../features/auth/stores/authStore'
const BanAppealModal = React.lazy(() =>
  import('../features/auth/components/BanAppealModal').then((m) => ({
    default: m.BanAppealModal,
  })),
)
import { NotificationCenter } from '../features/notifications/components/NotificationCenter'
import { UserProfileMenu } from '../features/auth'
import { Logo, BrandName } from '../ui/Logo'
const CommandPalette = React.lazy(() =>
  import('../ui/CommandPalette').then((m) => ({ default: m.CommandPalette })),
)
const QuickAddModal = React.lazy(() =>
  import('../features/transactions/components/QuickAddModal').then((m) => ({
    default: m.QuickAddModal,
  })),
)
import { CardSkeleton } from '../ui/Skeleton'
import { useSettingsStore } from '../features/settings/stores/settingsStore'
import { cn } from '../lib/cn'
import { useBackExitGuard } from '../ui/useBackExitGuard'
import { useBackClose } from '../ui/useBackClose'
import { useNativeBackButton } from '../ui/useNativeBackButton'
import { shouldTriggerQuickAddShortcut } from '../ui/keyboardShortcuts'
import { lightTap } from '../lib/haptics'
import { useNativeStatusBar } from '../ui/useNativeStatusBar'

const PRIMARY_TABS_DAILY = ['/', '/reports/summary', '/budgets', '/accounts'] as const
const PRIMARY_TABS_HOME = ['/transactions', '/reports/summary', '/budgets', '/accounts'] as const

function hasHorizontalScrollableAncestor(target: HTMLElement | null, boundary: HTMLElement | null): boolean {
  let el: HTMLElement | null = target
  while (el && el !== boundary) {
    if (el.scrollWidth > el.clientWidth + 4) {
      const style = window.getComputedStyle(el)
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return true
      }
    }
    el = el.parentElement
  }
  return false
}

export function AppShell() {
  useBackExitGuard()
  useNativeBackButton()
  useNativeStatusBar()
  const { t } = useTranslation()
  const location = useLocation()
  const matches = useMatches()
  const navigate = useNavigate()
  const { hideBalances, setHideBalances, theme, setTheme, startScreen } = useSettingsStore()
  const syncStatus = useSyncStore((s) => s.status)
  const userEmail = useAuthStore((s) => s.session?.user?.email ?? '')
  const signOut = useAuthStore((s) => s.signOut)
  const primaryTabs = startScreen === 'daily' ? PRIMARY_TABS_DAILY : PRIMARY_TABS_HOME

  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [isCmdOpen, setIsCmdOpen] = useState(false)
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false)
  const [isAppealOpen, setIsAppealOpen] = useState(false)
  const tabSwipeStartRef = useRef<{ x: number; y: number } | null>(null)
  const mainRef = useRef<HTMLElement>(null)

  useBackClose(isDrawerOpen, () => setIsDrawerOpen(false))

  // Close drawer and scroll to top on route change
  useEffect(() => {
    setIsDrawerOpen(false)
    const main = document.getElementById('main-content')
    if (main) {
      main.scrollTo(0, 0)
    }
  }, [location.pathname])

  // Global ⌘K / Ctrl+K, N (Quick Add on desktop), & Escape listeners
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setIsCmdOpen((prev) => !prev)
      } else if (e.key === 'Escape' && isDrawerOpen) {
        setIsDrawerOpen(false)
      } else if (
        !isCmdOpen &&
        !isDrawerOpen &&
        shouldTriggerQuickAddShortcut(e)
      ) {
        e.preventDefault()
        if (window.innerWidth >= 768) {
          setIsQuickAddOpen(true)
        } else {
          navigate('/transactions/new')
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isDrawerOpen, isCmdOpen, navigate])

  const currentMatch = matches[matches.length - 1]
  const titleKey = (currentMatch?.handle as { titleKey?: string } | undefined)?.titleKey
  const pageTitle = titleKey ? t(titleKey) : ''

  const hideTabBar = matches.some(
    (m) => (m.handle as { hideTabBar?: boolean } | undefined)?.hideTabBar === true,
  )

  const currentTabIndex = (primaryTabs as readonly string[]).indexOf(location.pathname)

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (currentTabIndex === -1 || hideTabBar || isDrawerOpen || isCmdOpen || e.touches.length !== 1) {
      tabSwipeStartRef.current = null
      return
    }
    const target = e.target as HTMLElement | null
    if (
      target?.closest(
        '[data-swipe-row="true"], [data-no-tab-swipe="true"], .recharts-wrapper, input, textarea, select, [role="slider"]',
      ) ||
      hasHorizontalScrollableAncestor(target, mainRef.current)
    ) {
      tabSwipeStartRef.current = null
      return
    }
    const touch = e.touches[0]
    if (!touch) return
    tabSwipeStartRef.current = { x: touch.clientX, y: touch.clientY }
  }

  const handleMainTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = tabSwipeStartRef.current
    tabSwipeStartRef.current = null
    if (!start || currentTabIndex === -1 || e.changedTouches.length !== 1) return
    const touch = e.changedTouches[0]
    if (!touch) return

    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 64 || Math.abs(dx) <= Math.abs(dy) * 1.6) return

    const nextIndex = dx < 0 ? currentTabIndex + 1 : currentTabIndex - 1
    const nextPath = primaryTabs[nextIndex]
    if (nextPath) {
      lightTap()
      navigate(nextPath, { replace: true })
    }
  }

  const pathname = location.pathname
  const isHomeRoute = pathname === '/home' || (pathname === '/' && startScreen === 'home')
  const isActivityActive =
    (pathname === '/' && startScreen !== 'home') ||
    pathname.startsWith('/transactions') ||
    pathname === '/calendar'
  const isPlanActive =
    pathname.startsWith('/budgets') ||
    pathname.startsWith('/bills') ||
    pathname.startsWith('/goals') ||
    pathname.startsWith('/loans')
  const isInsightsActive = pathname.startsWith('/reports')
  const isAccountsActive = pathname.startsWith('/accounts')
  const isSettingsActive =
    pathname.startsWith('/settings') || pathname.startsWith('/categories') || pathname === '/help'

  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-surface">
      {/* Slim Adaptive Top Utility Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-5 h-[calc(3.25rem+env(safe-area-inset-top))] sm:h-[calc(3.5rem+env(safe-area-inset-top))] pt-safe border-b border-border bg-surface/90 backdrop-blur-md shrink-0">
        {/* Left: Slide-over Drawer Trigger + Brand + Lightweight Breadcrumb */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label={t('nav.openMenu', 'Open navigation menu')}
            aria-expanded={isDrawerOpen}
            className="w-8 h-8 sm:w-9 sm:h-9 min-h-[44px] min-w-[44px] flex items-center justify-center -ml-0.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
          >
            <Menu size={20} />
          </button>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-1.5 sm:gap-2 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
          >
            <Logo size={24} className="rounded-md shrink-0" />
            <BrandName className="whitespace-nowrap shrink-0 text-[15px] sm:text-base font-extrabold text-text" />
          </button>

          {pageTitle && (
            <div className="hidden md:flex items-center gap-2 text-xs text-text-muted min-w-0">
              <span className="text-border">/</span>
              <span className="font-medium truncate">{pageTitle}</span>
            </div>
          )}
        </div>

        {/* Right: Quick Search, Privacy Eye, Sync, + New CTA, Profile */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsCmdOpen(true)}
            aria-label={t('common.search', 'Search')}
            className={cn(
              'hidden md:flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border',
              'bg-surface-elevated hover:bg-surface-overlay text-text-muted hover:text-text',
              'transition-colors text-xs',
            )}
          >
            <Search size={14} />
            <span>{t('common.search', 'Search…')}</span>
            <kbd className="ml-1 px-1 py-0.2 text-[10px] font-mono bg-surface-overlay border border-border rounded">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setHideBalances(!hideBalances)}
            aria-label={hideBalances ? t('settings.showBalances', 'Show balances') : t('settings.hideBalances', 'Hide balances')}
            title={hideBalances ? t('settings.showBalances', 'Show balances') : t('settings.hideBalances', 'Hide balances')}
            className="w-8 h-8 sm:w-9 sm:h-9 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
          >
            {hideBalances ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>

          <SyncStatusBadge />
          <NotificationCenter />

          <button
            type="button"
            onClick={() => {
              if (window.innerWidth >= 768) {
                setIsQuickAddOpen(true)
              } else {
                navigate('/transactions/new')
              }
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:brightness-105 text-xs font-semibold transition-all active:scale-[0.98]"
          >
            <Plus size={15} strokeWidth={2.5} />
            <span>{t('common.new', 'New')}</span>
          </button>

          <UserProfileMenu />
        </div>
      </header>

      {/* Main Scrollable Viewport — utilizes full width adaptively */}
      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        onTouchStart={handleMainTouchStart}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={() => {
          tabSwipeStartRef.current = null
        }}
        className={cn(
          'flex-1 overflow-y-auto outline-none scroll-pt-36',
          hideTabBar
            ? 'pb-[env(safe-area-inset-bottom)]'
            : 'pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-8',
        )}
      >
        <Suspense
          fallback={
            <div className="p-4 sm:p-6 max-w-[1360px] mx-auto space-y-4">
              <CardSkeleton />
              <CardSkeleton />
            </div>
          }
        >
          {syncStatus === 'suspended' && (
            <div
              role="alert"
              className="mx-auto max-w-[1360px] px-3 sm:px-5 lg:px-7 pt-3"
            >
              <div className="rounded-2xl border border-danger/30 bg-danger/10 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-danger">
                  <ShieldAlert size={18} className="shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-text">
                      {t('sync.suspendedTitle', 'Account Suspended')}
                    </p>
                    <p className="text-xs text-text-muted leading-relaxed">
                      {t(
                        'sync.suspendedDesc',
                        'Your account is currently suspended, so cloud sync and server access are disabled. Submit a ban appeal if you believe this was a mistake.',
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsAppealOpen(true)}
                    className="rounded-xl bg-danger px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity"
                  >
                    {t('sync.submitAppeal', 'Submit Ban Appeal')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs font-semibold text-text hover:bg-surface-overlay transition-colors"
                  >
                    {t('auth.signOut', 'Sign Out')}
                  </button>
                </div>
              </div>
            </div>
          )}
          <Suspense fallback={null}>
            <CurrencyMigrationBanner />
          </Suspense>
          <div key={location.pathname} className="animate-page-in">
            <Outlet />
          </div>
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation Bar (floating glassmorphic pill + elevated glow FAB) */}
      {!hideTabBar && (
        <nav
          aria-label="Main navigation"
          className="md:hidden fixed inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 glass rounded-3xl shadow-xl"
        >
          <div className="grid grid-cols-5 items-center justify-items-center h-16 px-1">
            <TabBarItem
              to={startScreen === 'daily' ? '/' : '/transactions'}
              icon={<ArrowLeftRight size={22} />}
              label={t('nav.daily', 'Daily')}
              forceActive={isActivityActive}
            />
            <TabBarItem
              to="/reports/summary"
              icon={<BarChart2 size={22} />}
              label={t('nav.stats', 'Stats')}
              forceActive={isInsightsActive}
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
              <Plus size={22} strokeWidth={2.5} />
            </button>

            <TabBarItem
              to="/budgets"
              icon={<Target size={22} />}
              label={t('nav.budgetLabel', 'Budget')}
              forceActive={isPlanActive}
            />
            <TabBarItem
              to="/accounts"
              icon={<Wallet size={22} />}
              label={t('nav.accounts', 'Accounts')}
              forceActive={isAccountsActive}
            />
          </div>
        </nav>
      )}

      {/* Slide-Over Navigation Drawer (Single Source of Truth — zero duplicates) */}
      <SlideOverDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        theme={theme}
        onThemeChange={setTheme}
        activeFlags={{
          home: isHomeRoute,
          activity: isActivityActive,
          plan: isPlanActive,
          insights: isInsightsActive,
          accounts: isAccountsActive,
          settings: isSettingsActive,
        }}
        onOpenCommandPalette={() => {
          setIsDrawerOpen(false)
          setIsCmdOpen(true)
        }}
      />

      {/* Global Command Palette */}
      {isCmdOpen && (
        <Suspense fallback={null}>
          <CommandPalette isOpen={isCmdOpen} onClose={() => setIsCmdOpen(false)} />
        </Suspense>
      )}

      {/* Desktop Quick Add Modal */}
      {isQuickAddOpen && (
        <Suspense fallback={null}>
          <QuickAddModal isOpen={isQuickAddOpen} onClose={() => setIsQuickAddOpen(false)} />
        </Suspense>
      )}

      {/* Ban Appeal Modal */}
      {isAppealOpen && (
        <Suspense fallback={null}>
          <BanAppealModal initialEmail={userEmail} onClose={() => setIsAppealOpen(false)} />
        </Suspense>
      )}
    </div>
  )
}

interface SlideOverDrawerProps {
  isOpen: boolean
  onClose: () => void
  theme: Theme
  onThemeChange: (theme: Theme) => void
  activeFlags: {
    home: boolean
    activity: boolean
    plan: boolean
    insights: boolean
    accounts: boolean
    settings: boolean
  }
  onOpenCommandPalette: () => void
}

function SlideOverDrawer({
  isOpen,
  onClose,
  theme,
  onThemeChange,
  activeFlags,
  onOpenCommandPalette,
}: SlideOverDrawerProps) {
  const { t } = useTranslation()

  if (!isOpen) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.closeMenu', 'Close navigation menu')}
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-xs border-0 cursor-default animate-in fade-in duration-150"
      />

      {/* Left Slide-Over Sheet */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('nav.navigation', 'Navigation')}
        className="relative z-10 w-[280px] max-w-[85vw] h-full bg-surface-elevated border-r border-border shadow-xl flex flex-col animate-in fade-in duration-150"
      >
        {/* Drawer Brand Header */}
        <div className="h-14 flex items-center justify-between px-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            <Logo size={24} className="rounded-md shrink-0" />
            <BrandName className="text-lg text-text" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close', 'Close')}
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Core 5 Workspaces */}
        <nav aria-label="Drawer navigation" className="flex-1 overflow-y-auto p-3 space-y-5">
          <div className="space-y-1">
            <span className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-text-subtle block mb-1.5">
              {t('nav.workspace', 'Workspace')}
            </span>
            <DrawerLink
              to="/transactions"
              icon={<ArrowLeftRight size={17} />}
              label={t('nav.daily', 'Daily')}
              forceActive={activeFlags.activity}
              onClick={onClose}
            />
            <DrawerLink
              to="/home"
              icon={<Home size={17} />}
              label={t('nav.home', 'Home')}
              forceActive={activeFlags.home}
              onClick={onClose}
            />
            <DrawerLink
              to="/accounts"
              icon={<Wallet size={17} />}
              label={t('nav.accounts', 'Accounts')}
              forceActive={activeFlags.accounts}
              onClick={onClose}
            />
            <DrawerLink
              to="/people"
              icon={<Users size={17} />}
              label={t('nav.people', 'People & IOUs')}
              onClick={onClose}
            />
            <DrawerLink
              to="/budgets"
              icon={<Target size={17} />}
              label={t('nav.budgetLabel', 'Budget')}
              hint="Budgets, Bills, Goals, Loans"
              forceActive={activeFlags.plan}
              onClick={onClose}
            />
            <DrawerLink
              to="/reports/summary"
              icon={<BarChart2 size={17} />}
              label={t('nav.stats', 'Stats')}
              forceActive={activeFlags.insights}
              onClick={onClose}
            />
          </div>

          <div className="border-t border-border/70 pt-3 space-y-1">
            <span className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-text-subtle block mb-1.5">
              {t('nav.tools', 'Tools')}
            </span>
            <DrawerLink
              to="/export"
              icon={<ArrowDownToLine size={17} />}
              label={t('nav.export', 'Export')}
              onClick={onClose}
            />
            <DrawerLink
              to="/settings"
              icon={<Settings size={17} />}
              label={t('nav.settings', 'Settings')}
              forceActive={activeFlags.settings}
              onClick={onClose}
            />
          </div>
        </nav>

        {/* Drawer Footer: Search & Theme Switch */}
        <div className="p-3 border-t border-border bg-surface/60 space-y-2.5 pb-safe">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-surface-elevated hover:bg-surface-overlay text-xs text-text-muted hover:text-text transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search size={14} />
              <span>{t('common.quickSearch', 'Quick Search')}</span>
            </span>
            <kbd className="px-1.5 py-0.2 text-[10px] font-mono bg-surface-overlay border border-border rounded">
              ⌘K
            </kbd>
          </button>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-text-muted pl-1">
              {t('settings.themeLabel', 'Theme')}
            </span>
            <div className="inline-flex p-0.5 rounded-lg border border-border bg-surface-elevated">
              {(['light', 'dark', 'system'] as Theme[]).map((thm) => (
                <button
                  key={thm}
                  type="button"
                  onClick={() => onThemeChange(thm)}
                  aria-label={`Set ${thm} theme`}
                  title={thm}
                  className={cn(
                    'p-1.5 rounded-md text-xs transition-colors',
                    theme === thm
                      ? 'bg-primary text-primary-foreground'
                      : 'text-text-muted hover:text-text',
                  )}
                >
                  {thm === 'light' ? <Sun size={13} /> : thm === 'dark' ? <Moon size={13} /> : <Monitor size={13} />}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  )
}

interface DrawerLinkProps {
  to: string
  icon: React.ReactNode
  label: string
  hint?: string
  end?: boolean
  forceActive?: boolean
  onClick: () => void
}

function DrawerLink({ to, icon, label, hint, end, forceActive, onClick }: DrawerLinkProps) {
  return (
    <NavLink
      to={to}
      end={Boolean(end)}
      onClick={onClick}
      className={({ isActive }) => {
        const active = forceActive ?? isActive
        return cn(
          'relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors',
          active
            ? 'bg-primary/10 text-primary font-semibold before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-primary'
            : 'text-text-muted hover:bg-surface-overlay hover:text-text font-medium',
        )
      }}
    >
      <span className="shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint && <span className="block text-[10px] text-text-subtle truncate">{hint}</span>}
      </div>
    </NavLink>
  )
}

interface TabBarItemProps {
  to: string
  icon: React.ReactNode
  label: string
  end?: boolean
  forceActive?: boolean
}

function TabBarItem({ to, icon, label, end, forceActive }: TabBarItemProps) {
  return (
    <NavLink
      to={to}
      replace
      end={Boolean(end)}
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
              {icon}
            </span>
            <span className="text-xs font-medium leading-tight">{label}</span>
          </>
        )
      }}
    </NavLink>
  )
}
