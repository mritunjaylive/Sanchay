import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  X,
} from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import { cn } from '../../../lib/cn'
import { BrandName, Logo } from '../../../ui/Logo'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  MOBILE_BOTTOM_TAB_PATH_SET,
  MOBILE_DRAWER_EXTRA_TOOLS,
  PRIMARY_NAV,
  TOOLS_NAV,
  type NavItem,
} from '../config/navigationConfig'
import { MOBILE_DOCK_MEDIA_QUERY, useMediaQuery } from '../../../ui/useMediaQuery'
import { markNavigationOverlayClose } from '../../../ui/useBackClose'

export interface DesktopSidebarProps {
  isDrawerOpen?: boolean
  onCloseDrawer?: () => void
  onOpenCommandPalette?: () => void
}

interface SidebarNavItemProps {
  item: NavItem
  isExpanded: boolean
  isDrawer: boolean
  onNavigate?: (() => void) | undefined
}

function SidebarNavItem({
  item,
  isExpanded,
  isDrawer,
  onNavigate,
}: SidebarNavItemProps) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const startScreen = useSettingsStore((s) => s.startScreen)
  const Icon = item.icon
  const label = t(item.titleKey, item.defaultLabel)
  const customActive = item.matchFn ? item.matchFn(pathname, startScreen) : undefined
  const isSameRoute = pathname === item.to || (pathname === '/' && startScreen === 'daily' && item.to === '/transactions') || (pathname === '/' && startScreen === 'home' && item.to === '/home')
  const replaceDrawerSentinel =
    isDrawer &&
    !isSameRoute &&
    typeof window !== 'undefined' &&
    Boolean((window.history.state as { overlayCloseSentinel?: boolean } | null)?.overlayCloseSentinel)

  return (
    <NavLink
      to={item.to}
      replace={replaceDrawerSentinel}
      onClick={
        onNavigate
          ? () => {
              if (!isSameRoute) {
                markNavigationOverlayClose()
              }
              onNavigate()
            }
          : undefined
      }
      aria-label={label}
      title={!isExpanded && !isDrawer ? label : undefined}
      className={({ isActive }) => {
        const active = customActive ?? isActive
        return cn(
          'group relative flex items-center rounded-lg text-sm transition-colors',
          isDrawer || isExpanded
            ? 'gap-3 px-3 py-2.5'
            : 'justify-center px-0 py-2.5 xl:gap-3 xl:px-3',
          !isDrawer && !isExpanded && 'xl:justify-center xl:px-0',
          active
            ? 'bg-primary/10 text-primary font-semibold before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-primary'
            : 'text-text-muted hover:bg-surface-overlay hover:text-text font-medium',
        )
      }}
    >
      <span className="shrink-0">
        <Icon size={18} />
      </span>

      <div
        className={cn(
          'min-w-0 flex-1',
          !isDrawer && (isExpanded ? 'hidden xl:block' : 'hidden'),
        )}
      >
        <span className="block truncate">{label}</span>
        {item.hint && (
          <span className="block text-[10px] text-text-subtle truncate">
            {item.hint}
          </span>
        )}
      </div>

      {/* Hover tooltip when icon-only (1024-1279px always, or >=1280px when collapsed) */}
      {!isDrawer && (
        <span
          role="tooltip"
          className={cn(
            'pointer-events-none invisible opacity-0 group-hover:visible group-hover:opacity-100',
            'absolute left-full ml-2.5 z-40 whitespace-nowrap rounded-lg border border-border',
            'bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-text shadow-lg',
            'transition-opacity duration-150',
            isExpanded && 'xl:hidden',
          )}
        >
          {label}
        </span>
      )}
    </NavLink>
  )
}

function SidebarNavSections({
  isExpanded,
  isDrawer,
  onNavigate,
}: {
  isExpanded: boolean
  isDrawer: boolean
  onNavigate?: (() => void) | undefined
}) {
  const { t } = useTranslation()
  const isPhoneDockViewport = useMediaQuery(MOBILE_DOCK_MEDIA_QUERY)
  const dedupeForPhoneDock = isDrawer && isPhoneDockViewport
  const primaryItems = dedupeForPhoneDock
    ? PRIMARY_NAV.filter((item) => !MOBILE_BOTTOM_TAB_PATH_SET.has(item.to))
    : PRIMARY_NAV
  const toolsItems = dedupeForPhoneDock
    ? [...MOBILE_DRAWER_EXTRA_TOOLS, ...TOOLS_NAV]
    : TOOLS_NAV
  const primarySectionLabel = dedupeForPhoneDock
    ? t('nav.overview', 'Overview')
    : t('nav.workspace', 'Workspace')
  const showSectionLabels = isDrawer || isExpanded

  return (
    <nav
      aria-label={isDrawer ? 'Drawer navigation' : 'Desktop sidebar navigation'}
      className={cn(
        'flex-1 space-y-5',
        isDrawer ? 'overflow-y-auto p-3' : 'overflow-visible p-2',
      )}
    >
      <div className="space-y-1">
        {showSectionLabels && (
          <span
            className={cn(
              'px-2.5 text-[10px] font-semibold uppercase tracking-wider text-text-subtle mb-1.5',
              isDrawer ? 'block' : 'hidden xl:block',
            )}
          >
            {primarySectionLabel}
          </span>
        )}
        {primaryItems.map((item) => (
          <SidebarNavItem
            key={item.to}
            item={item}
            isExpanded={isExpanded}
            isDrawer={isDrawer}
            onNavigate={onNavigate}
          />
        ))}
      </div>

      <div className="border-t border-border/70 pt-3 space-y-1">
        {showSectionLabels && (
          <span
            className={cn(
              'px-2.5 text-[10px] font-semibold uppercase tracking-wider text-text-subtle mb-1.5',
              isDrawer ? 'block' : 'hidden xl:block',
            )}
          >
            {t('nav.tools', 'Tools')}
          </span>
        )}
        {toolsItems.map((item) => (
          <SidebarNavItem
            key={item.to}
            item={item}
            isExpanded={isExpanded}
            isDrawer={isDrawer}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </nav>
  )
}

export function DesktopSidebar({
  isDrawerOpen = false,
  onCloseDrawer,
  onOpenCommandPalette,
}: DesktopSidebarProps) {
  const { t } = useTranslation()
  const sidebarCollapsed = useSettingsStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useSettingsStore((s) => s.setSidebarCollapsed)
  const theme = useSettingsStore((s) => s.theme)
  const setTheme = useSettingsStore((s) => s.setTheme)

  const isExpanded = !sidebarCollapsed

  return (
    <>
      {/* Persistent left rail: hidden <1024px, collapsed w-[72px] at 1024-1279px, expanded w-60 or collapsed w-[72px] at >=1280px */}
      <aside
        aria-label={t('nav.sidebar', 'Primary sidebar')}
        data-testid="desktop-sidebar"
        data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        className={cn(
          'hidden lg:flex flex-col fixed left-0 top-[calc(3.5rem+env(safe-area-inset-top))] bottom-0 z-20',
          'glass-lite border-y-0 border-l-0 border-r border-border transition-[width] duration-200',
          'w-[72px]',
          isExpanded ? 'xl:w-60' : 'xl:w-[72px]',
        )}
      >
        <SidebarNavSections isExpanded={isExpanded} isDrawer={false} />

        {/* Collapse / expand preference toggle (>=1280px) */}
        <div className="hidden xl:flex p-2 border-t border-border/70">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            data-testid="sidebar-collapse-toggle"
            aria-label={
              isExpanded
                ? t('nav.collapseSidebar', 'Collapse sidebar')
                : t('nav.expandSidebar', 'Expand sidebar')
            }
            aria-expanded={isExpanded}
            title={
              isExpanded
                ? t('nav.collapseSidebar', 'Collapse sidebar')
                : t('nav.expandSidebar', 'Expand sidebar')
            }
            className={cn(
              'w-full flex items-center gap-3 rounded-lg py-2 text-xs font-medium',
              'text-text-muted hover:text-text hover:bg-surface-overlay transition-colors',
              isExpanded ? 'px-3 justify-start' : 'px-0 justify-center',
            )}
          >
            {isExpanded ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
            {isExpanded && (
              <span className="truncate">
                {t('nav.collapseSidebar', 'Collapse sidebar')}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Slide-over navigation drawer for mobile (<768px) and tablet (768-1023px) */}
      {isDrawerOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              tabIndex={-1}
              aria-label={t('common.closeMenu', 'Close navigation menu')}
              onClick={onCloseDrawer}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs border-0 cursor-default animate-in fade-in duration-150"
            />

            <aside
              role="dialog"
              aria-modal="true"
              aria-label={t('nav.navigation', 'Navigation')}
              className="relative z-10 w-[280px] max-w-[85vw] h-full glass-strong border-y-0 border-l-0 border-r border-border shadow-xl flex flex-col animate-in fade-in duration-150"
            >
              <div className="min-h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] flex items-center justify-between px-4 border-b border-border shrink-0">
                <div className="flex items-center gap-2.5">
                  <Logo size={24} className="rounded-md shrink-0" />
                  <BrandName className="text-lg text-text" />
                </div>
                <button
                  type="button"
                  onClick={onCloseDrawer}
                  aria-label={t('common.close', 'Close')}
                  className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <SidebarNavSections
                isExpanded
                isDrawer
                onNavigate={onCloseDrawer}
              />

              <div className="p-3 border-t border-border/70 bg-surface-overlay/45 space-y-2.5 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
                {onOpenCommandPalette && (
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
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-text-muted pl-1">
                    {t('settings.themeLabel', 'Theme')}
                  </span>
                  <div className="inline-flex p-0.5 rounded-lg border border-border bg-surface-elevated">
                    {(['light', 'dark', 'system'] as Theme[]).map((thm) => (
                      <button
                        key={thm}
                        type="button"
                        onClick={() => setTheme(thm)}
                        aria-label={`Set ${thm} theme`}
                        title={thm}
                        className={cn(
                          'p-1.5 rounded-md text-xs transition-colors',
                          theme === thm
                            ? 'bg-primary text-primary-foreground'
                            : 'text-text-muted hover:text-text',
                        )}
                      >
                        {thm === 'light' ? (
                          <Sun size={13} />
                        ) : thm === 'dark' ? (
                          <Moon size={13} />
                        ) : (
                          <Monitor size={13} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </>
  )
}
