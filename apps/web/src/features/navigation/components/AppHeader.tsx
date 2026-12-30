import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Menu, Plus, Search } from 'lucide-react'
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
    <header className="sticky top-0 z-20 flex items-center justify-between gap-1 sm:gap-2 px-2.5 sm:px-5 h-[calc(3.25rem+env(safe-area-inset-top))] sm:h-[calc(3.5rem+env(safe-area-inset-top))] pt-safe bg-surface md:border-b md:border-border/70 shrink-0">
      {/* Left: Tablet drawer trigger (768-1023px only) + Brand (<1024px) + Desktop Page Title */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenDrawer}
          aria-label={t('nav.openMenu', 'Open navigation menu')}
          aria-expanded={isDrawerOpen}
          className="hidden md:flex lg:hidden min-h-[44px] min-w-[44px] items-center justify-center -ml-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
        >
          <Menu size={20} aria-hidden="true" />
        </button>

        {/* Logo + Brand shown <1024px (on >=1024px logo sits at top of the full-height sidebar) */}
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label={homeTitle}
          title={homeTitle}
          className="lg:hidden flex items-center gap-1.5 sm:gap-2 px-1 py-1 -ml-0.5 rounded-lg hover:bg-surface-overlay/70 active:scale-[0.98] transition-all shrink-0 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Logo size={24} className="rounded-md shrink-0" />
          <BrandName className="inline whitespace-nowrap shrink-0 text-[15px] sm:text-base font-bold text-text" />
        </button>

        {pageTitle && (
          <div className="hidden lg:flex items-center gap-2 text-sm text-text min-w-0">
            <span className="font-semibold truncate">{pageTitle}</span>
          </div>
        )}
      </div>

      {/* Right: Phone [Eye, Bell, Search, Avatar w/ sync dot]; Desktop [Eye, Sync, Bell, + Add, Avatar] */}
      <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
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
          className="hidden min-[360px]:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
        >
          {hideBalances ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>

        {/* Full SyncStatusBadge on tablet/desktop (md+); phone shows sync dot on Avatar + 1-tap menu row */}
        <div className="hidden md:flex items-center shrink-0">
          <SyncStatusBadge />
        </div>

        <NotificationCenter />

        {/* Phone Search button beside Avatar (desktop has Commands at bottom of sidebar) */}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label={t('common.search', 'Search')}
          title={t('common.search', 'Search')}
          data-testid="header-search-btn"
          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
        >
          <Search size={18} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenQuickAdd}
          aria-label={t('nav.newTransaction', 'New Transaction')}
          className="hidden sm:inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-[12px] bg-primary text-primary-foreground hover:brightness-110 text-xs font-semibold transition-all active:scale-[0.98] shrink-0"
        >
          <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
          <span>{t('nav.add', 'Add')}</span>
        </button>

        <UserProfileMenu />
      </div>
    </header>
  )
}
