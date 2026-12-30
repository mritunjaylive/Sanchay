import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Monitor, Moon, Sun, X } from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import { cn } from '../../../lib/cn'
import { lightTap } from '../../../lib/haptics'
import { markNavigationOverlayClose, useBackClose } from '../../../ui/useBackClose'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  MOBILE_MORE_PRIMARY_NAV,
  MOBILE_MORE_TOOLS_NAV,
  type NavItem,
} from '../config/navigationConfig'

export interface MobileMoreSheetProps {
  isOpen: boolean
  onClose: () => void
}

function MoreSheetRow({
  item,
  onClose,
}: {
  item: NavItem
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const startScreen = useSettingsStore((s) => s.startScreen)
  const Icon = item.icon
  const label = t(item.titleKey, item.defaultLabel)
  const customActive = item.matchFn ? item.matchFn(pathname, startScreen, search) : undefined
  const isSameRoute =
    pathname === item.to ||
    (pathname === '/' && startScreen === 'daily' && item.to === '/transactions') ||
    (pathname === '/' && startScreen === 'home' && item.to === '/home')
  const replaceSentinel =
    !isSameRoute &&
    typeof window !== 'undefined' &&
    Boolean((window.history.state as { overlayCloseSentinel?: boolean } | null)?.overlayCloseSentinel)

  return (
    <NavLink
      to={item.to}
      replace={replaceSentinel}
      onClick={() => {
        lightTap()
        if (!isSameRoute) {
          markNavigationOverlayClose()
        }
        onClose()
      }}
      className={({ isActive }) => {
        const active = customActive ?? isActive
        return cn(
          'flex items-center gap-3 px-4 min-h-[48px] py-2.5 text-sm transition-colors',
          active
            ? 'text-primary font-semibold bg-primary/10'
            : 'text-text font-medium hover:bg-surface-overlay/70',
        )
      }}
    >
      <Icon size={18} className="shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0 truncate">{label}</span>
      <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
    </NavLink>
  )
}

export function MobileMoreSheet({ isOpen, onClose }: MobileMoreSheetProps) {
  const { t } = useTranslation()
  const theme = useSettingsStore((s) => s.theme)
  const setTheme = useSettingsStore((s) => s.setTheme)

  useBackClose(isOpen, onClose)

  if (!isOpen) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end md:hidden">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.closeMenu', 'Close navigation menu')}
        onClick={onClose}
        className="fixed inset-0 bg-black/55 backdrop-blur-xs border-0 cursor-default animate-in fade-in duration-150"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('nav.more', 'More')}
        data-testid="mobile-more-sheet"
        className="relative z-10 w-full max-h-[85dvh] overflow-y-auto rounded-t-[24px] border-t border-border bg-surface-elevated shadow-xl pb-[max(env(safe-area-inset-bottom),1rem)] animate-in slide-in-from-bottom duration-200"
      >
        <div className="flex items-center justify-between px-4 pt-4 pb-2.5 border-b border-border/60">
          <h2 className="text-base font-bold text-text">{t('nav.more', 'More')}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close', 'Close')}
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav aria-label={t('nav.more', 'More')} className="divide-y divide-border/60">
          <div className="py-1 divide-y divide-border/50">
            {MOBILE_MORE_PRIMARY_NAV.map((item) => (
              <MoreSheetRow key={item.to} item={item} onClose={onClose} />
            ))}
          </div>

          <div className="pt-2 pb-1">
            <div className="px-4 pb-1 text-xs font-semibold text-text-muted">
              {t('nav.tools', 'Tools')}
            </div>
            <div className="divide-y divide-border/50">
              {MOBILE_MORE_TOOLS_NAV.map((item) => (
                <MoreSheetRow key={item.to} item={item} onClose={onClose} />
              ))}
            </div>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-text">
              {t('settings.themeLabel', 'Theme')}
            </span>
            <div
              role="group"
              aria-label={t('settings.themeLabel', 'Theme')}
              className="inline-flex p-0.5 rounded-xl border border-border bg-surface-overlay"
            >
              {(['light', 'dark', 'system'] as Theme[]).map((thm) => (
                <button
                  key={thm}
                  type="button"
                  onClick={() => setTheme(thm)}
                  aria-label={`Set ${thm} theme`}
                  aria-pressed={theme === thm}
                  title={thm}
                  className={cn(
                    'min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center transition-colors',
                    theme === thm
                      ? 'bg-primary text-primary-foreground'
                      : 'text-text-muted hover:text-text',
                  )}
                >
                  {thm === 'light' ? (
                    <Sun size={16} aria-hidden="true" />
                  ) : thm === 'dark' ? (
                    <Moon size={16} aria-hidden="true" />
                  ) : (
                    <Monitor size={16} aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </nav>
      </div>
    </div>,
    document.body,
  )
}
