import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Menu, Plus, Search } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { BrandName, Logo } from '../../../ui/Logo'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { SyncStatusBadge } from '../../sync/components/SyncStatusBadge'
import { NotificationCenter } from '../../notifications/components/NotificationCenter'
import { UserProfileMenu } from '../../auth'

export interface AppHeaderProps {
  pageTitle: string
  isDrawerOpen?: boolean
  onOpenDrawer: () => void
  onOpenSearch: () => void
  onOpenQuickAdd: () => void
}

export function AppHeader({
  pageTitle,
  isDrawerOpen = false,
  onOpenDrawer,
  onOpenSearch,
  onOpenQuickAdd,
}: AppHeaderProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const hideBalances = useSettingsStore((s) => s.hideBalances)
  const setHideBalances = useSettingsStore((s) => s.setHideBalances)
  const startScreen = useSettingsStore((s) => s.startScreen)
  const homeTitle =
    startScreen === 'home'
      ? t('nav.goHome', 'Sanchay Home')
      : t('nav.goToStart', 'Go to start screen')

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-5 h-[calc(3.25rem+env(safe-area-inset-top))] sm:h-[calc(3.5rem+env(safe-area-inset-top))] pt-safe border-x-0 border-t-0 glass shrink-0">
      {/* Left: Drawer Trigger (<1024px) + Brand + Lightweight Breadcrumb */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenDrawer}
          aria-label={t('nav.openMenu', 'Open navigation menu')}
          aria-expanded={isDrawerOpen}
          className="lg:hidden w-8 h-8 sm:w-9 sm:h-9 min-h-[44px] min-w-[44px] flex items-center justify-center -ml-0.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
        >
          <Menu size={20} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label={homeTitle}
          title={homeTitle}
          className="flex items-center gap-1.5 sm:gap-2 px-1.5 py-1 -ml-1 rounded-lg hover:bg-surface-overlay/70 active:scale-[0.98] transition-all shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Logo size={24} className="rounded-md shrink-0" />
          <BrandName className="hidden min-[360px]:inline whitespace-nowrap shrink-0 text-[15px] sm:text-base font-bold text-text" />
        </button>

        {pageTitle && (
          <div className="hidden lg:flex items-center gap-2 text-xs text-text-muted min-w-0">
            <span className="text-border">/</span>
            <span className="font-medium truncate">{pageTitle}</span>
          </div>
        )}
      </div>

      {/* Right: Quick Search, Privacy Eye, Sync, Notifications, + New CTA, Profile */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label={t('common.search', 'Search')}
          className={cn(
            'hidden md:flex items-center gap-2 px-2.5 min-h-[44px] py-1.5 rounded-lg border border-border',
            'bg-surface-elevated hover:bg-surface-overlay text-text-muted hover:text-text',
            'transition-colors text-xs',
          )}
        >
          <Search size={14} aria-hidden="true" />
          <span>{t('common.search', 'Search…')}</span>
          <kbd className="ml-1 px-1 py-0.2 text-xs font-mono bg-surface-overlay border border-border rounded">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          data-testid="balance-toggle-btn"
          onClick={() => setHideBalances(!hideBalances)}
          aria-label={
            hideBalances
              ? t('settings.showBalances', 'Show balances')
              : t('settings.hideBalances', 'Hide balances')
          }
          title={
            hideBalances
              ? t('settings.showBalances', 'Show balances')
              : t('settings.hideBalances', 'Hide balances')
          }
          className="w-8 h-8 sm:w-9 sm:h-9 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
        >
          {hideBalances ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>

        <SyncStatusBadge />
        <NotificationCenter />

        <button
          type="button"
          onClick={onOpenQuickAdd}
          aria-label={t('nav.newTransaction', 'New Transaction')}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 min-h-[44px] py-1.5 rounded-lg bg-primary text-primary-foreground hover:brightness-105 text-xs font-semibold transition-all active:scale-[0.98]"
        >
          <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
          <span>{t('common.new', 'New')}</span>
        </button>

        <UserProfileMenu />
      </div>
    </header>
  )
}
