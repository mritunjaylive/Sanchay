import React, { Suspense, useState, useEffect, useRef } from 'react'
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ShieldAlert } from 'lucide-react'
import { useSyncStore } from '../features/sync/stores/syncStore'
import { ensureLocaleChunks } from '../i18n/i18n'
const CurrencyMigrationBanner = React.lazy(() =>
  Promise.all([
    import('../features/fx/components/CurrencyMigrationGate'),
    ensureLocaleChunks(['accounts', 'reports', 'settings']),
  ]).then(([m]) => ({
    default: m.CurrencyMigrationBanner,
  })),
)
import { useAuthStore } from '../features/auth/stores/authStore'
const BanAppealModal = React.lazy(() =>
  import('../features/auth/components/BanAppealModal').then((m) => ({
    default: m.BanAppealModal,
  })),
)
const CommandPalette = React.lazy(() =>
  import('../ui/CommandPalette').then((m) => ({ default: m.CommandPalette })),
)
const QuickAddModal = React.lazy(() =>
  Promise.all([
    import('../features/transactions/components/QuickAddModal'),
    ensureLocaleChunks(['transactions', 'accounts']),
  ]).then(([m]) => ({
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
import {
  AppHeader,
  DesktopSidebar,
  MobileBottomNavigation,
} from '../features/navigation'
import { getMobileSwipePaths } from '../features/navigation/config/navigationConfig'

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
  const startScreen = useSettingsStore((s) => s.startScreen)
  const sidebarCollapsed = useSettingsStore((s) => s.sidebarCollapsed)
  const syncStatus = useSyncStore((s) => s.status)
  const userEmail = useAuthStore((s) => s.session?.user?.email ?? '')
  const signOut = useAuthStore((s) => s.signOut)
  const primaryTabs = getMobileSwipePaths(startScreen)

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

  const handleOpenQuickAdd = () => {
    if (window.innerWidth >= 768) {
      setIsQuickAddOpen(true)
    } else {
      navigate('/transactions/new')
    }
  }

  return (
    <div className="relative isolate flex h-dvh overflow-hidden bg-surface">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 ambient-backdrop"
      />
      <DesktopSidebar
        isDrawerOpen={isDrawerOpen}
        onCloseDrawer={() => setIsDrawerOpen(false)}
        onOpenCommandPalette={() => {
          setIsDrawerOpen(false)
          setIsCmdOpen(true)
        }}
      />

      {/* Right column: slim top bar sits beside the full-height sidebar on >=1024px */}
      <div
        className={cn(
          'flex-1 flex flex-col min-w-0 h-full transition-[margin] duration-200',
          'ml-0 lg:ml-[72px]',
          !sidebarCollapsed && 'xl:ml-60',
        )}
      >
        <AppHeader
          pageTitle={pageTitle}
          isDrawerOpen={isDrawerOpen}
          onOpenDrawer={() => setIsDrawerOpen(true)}
          onOpenSearch={() => setIsCmdOpen(true)}
          onOpenQuickAdd={handleOpenQuickAdd}
        />

        {/* Main Scrollable Viewport */}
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
            <div className="w-full px-3 sm:px-5 lg:px-7 py-2.5 sm:py-4 space-y-4">
              <CardSkeleton />
              <CardSkeleton />
            </div>
          }
        >
          {syncStatus === 'suspended' && (
            <div
              role="alert"
              className="w-full px-3 sm:px-5 lg:px-7 pt-3"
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
      </div>

      <MobileBottomNavigation hideTabBar={hideTabBar} />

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
