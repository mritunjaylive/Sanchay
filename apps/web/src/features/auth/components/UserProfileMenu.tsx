import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { SyncStatus } from '@sanchay/shared'
import { useAuthStore } from '../stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useSyncStore } from '../../sync/stores/syncStore'
import { SyncDiagnosticsModal } from '../../sync/components/SyncDiagnosticsModal'
import { extractUserFullName } from '../lib/userDisplayName'
import { useSyncedAvatar } from '../hooks/useSyncedAvatar'
import { Avatar, confirmDialog } from '../../../ui'
import { markNavigationOverlayClose, useBackClose } from '../../../ui/useBackClose'
import { cn } from '../../../lib/cn'

const MENU_WIDTH = 256
const VIEWPORT_MARGIN = 8
const MENU_OFFSET = 6

interface MenuPosition {
  top: number
  left: number
  width: number
  maxHeight: number
}

const SYNC_DOT_CLASS: Record<SyncStatus, string> = {
  synced: 'bg-income',
  syncing: 'bg-primary animate-pulse',
  pending: 'bg-highlight',
  offline: 'bg-text-muted',
  error: 'bg-danger',
  auth_required: 'bg-danger',
  suspended: 'bg-danger',
}

const SYNC_ICON: Record<SyncStatus, typeof CheckCircle2> = {
  synced: CheckCircle2,
  syncing: RefreshCw,
  pending: Clock,
  offline: WifiOff,
  error: AlertCircle,
  auth_required: Wifi,
  suspended: ShieldAlert,
}

const SYNC_LABEL_KEY: Record<SyncStatus, string> = {
  synced: 'sync.synced',
  syncing: 'sync.syncing',
  pending: 'sync.pending',
  offline: 'sync.offline',
  error: 'sync.error',
  auth_required: 'sync.authRequired',
  suspended: 'sync.suspended',
}

const SYNC_TEXT_CLASS: Record<SyncStatus, string> = {
  synced: 'text-income',
  syncing: 'text-primary',
  pending: 'text-text',
  offline: 'text-text-muted',
  error: 'text-danger',
  auth_required: 'text-danger',
  suspended: 'text-danger',
}

export function UserProfileMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  const user = useAuthStore((s) => s.session?.user)
  const isAdmin = user?.app_metadata?.['role'] === 'admin'
  const profile = useAuthStore((s) => s.profile)
  const signOut = useAuthStore((s) => s.signOut)
  const hideBalances = useSettingsStore((s) => s.hideBalances)
  const setHideBalances = useSettingsStore((s) => s.setHideBalances)
  const syncStatus = useSyncStore((s) => s.status)
  const pendingCount = useSyncStore((s) => s.pendingCount)
  const SyncIcon = SYNC_ICON[syncStatus]
  const syncLabel =
    syncStatus === 'pending' && pendingCount > 0
      ? t('sync.pending', { count: pendingCount })
      : t(SYNC_LABEL_KEY[syncStatus])

  const closeMenu = useCallback((returnFocus = false) => {
    setIsOpen(false)
    if (returnFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus()
      })
    }
  }, [])

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const viewportW = window.innerWidth || document.documentElement.clientWidth
    const viewportH = window.innerHeight || document.documentElement.clientHeight
    const width = Math.min(MENU_WIDTH, Math.max(200, viewportW - VIEWPORT_MARGIN * 2))
    const idealLeft = rect.right - width
    const left = Math.max(VIEWPORT_MARGIN, Math.min(idealLeft, viewportW - width - VIEWPORT_MARGIN))
    const top = Math.max(VIEWPORT_MARGIN, rect.bottom + MENU_OFFSET)
    const maxHeight = Math.max(160, viewportH - top - VIEWPORT_MARGIN)
    setMenuPos({ top, left, width, maxHeight })
  }, [])

  useBackClose(isOpen, () => closeMenu(true))

  useLayoutEffect(() => {
    if (!isOpen) {
      setMenuPos(null)
      return
    }
    updatePosition()
  }, [isOpen, updatePosition])

  useEffect(() => {
    if (!isOpen) return

    // Move focus to the first menuitem on open while preserving keyboard navigation
    const rafId = requestAnimationFrame(() => {
      const items = dropdownRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      )
      const firstVisible = items ? Array.from(items).find((el) => el.offsetParent !== null || el.getClientRects().length > 0) : undefined
      ;(firstVisible ?? items?.[0])?.focus()
    })

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
        return
      }
      const focusWasInside = Boolean(
        document.activeElement && dropdownRef.current?.contains(document.activeElement),
      )
      closeMenu(focusWasInside)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeMenu(true)
        return
      }

      const menu = dropdownRef.current
      if (!menu) return

      const allItems = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
      )
      const visibleItems = allItems.filter((el) => el.offsetParent !== null || el.getClientRects().length > 0)
      const items = visibleItems.length > 0 ? visibleItems : allItems
      if (items.length === 0) return

      const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement)

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        items[(activeIdx + 1) % items.length]?.focus()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        items[(activeIdx - 1 + items.length) % items.length]?.focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        items[0]?.focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        items[items.length - 1]?.focus()
      } else if (event.key === 'Tab') {
        if (event.shiftKey && activeIdx <= 0) {
          event.preventDefault()
          closeMenu(true)
        } else if (!event.shiftKey && (activeIdx === items.length - 1 || activeIdx === -1)) {
          event.preventDefault()
          closeMenu(true)
        }
      }
    }

    window.addEventListener('resize', updatePosition)
    window.addEventListener('orientationchange', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    const vv = window.visualViewport
    vv?.addEventListener('resize', updatePosition)
    vv?.addEventListener('scroll', updatePosition)
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('orientationchange', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      vv?.removeEventListener('resize', updatePosition)
      vv?.removeEventListener('scroll', updatePosition)
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, closeMenu, updatePosition])

  const displayName =
    profile?.displayName?.trim() ||
    extractUserFullName(user) ||
    user?.email?.split('@')[0] ||
    t('profile.defaultName', 'My Profile')

  const avatarUrl = useSyncedAvatar()

  const handleNavigate = (path: string) => {
    const replaceSentinel =
      typeof window !== 'undefined' &&
      Boolean((window.history.state as { overlayCloseSentinel?: boolean } | null)?.overlayCloseSentinel)
    markNavigationOverlayClose()
    setIsOpen(false)
    navigate(path, { replace: replaceSentinel })
  }

  const handleSignOut = async () => {
    setIsOpen(false)
    const result = await signOut()
    if (!result.ok) {
      const proceed = await confirmDialog({
        title: t('settings.unsyncedChangesTitle', 'Unsynced changes'),
        message: t('settings.unsyncedChangesMessage', {
          count: result.pending,
          defaultValue: `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
        }),
        confirmLabel: t('settings.signOutAnyway', 'Sign out anyway'),
        variant: 'danger',
      })
      if (!proceed) return
      await signOut({ discardUnsynced: true })
    }
    navigate('/auth/sign-in')
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (isOpen ? closeMenu(true) : setIsOpen(true))}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={t('profile.menuLabel', 'User profile and account options')}
        className={cn(
          'flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:w-auto p-0.5 sm:px-2 sm:py-1 rounded-lg transition-colors duration-150 shrink-0',
          'hover:bg-surface-overlay border border-transparent hover:border-border',
          'focus:outline-none focus:ring-2 focus:ring-primary',
          isOpen && 'bg-surface-overlay border-border',
        )}
      >
        <span className="relative shrink-0">
          <Avatar
            src={avatarUrl}
            name={displayName}
            size="sm"
            className="ring-1 ring-border"
          />
          <span
            data-testid="avatar-sync-dot"
            aria-hidden="true"
            className={cn(
              'md:hidden absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-surface-elevated',
              SYNC_DOT_CLASS[syncStatus],
            )}
          />
        </span>

        <span className="hidden lg:block text-xs font-medium text-text truncate max-w-[110px]">
          {displayName}
        </span>

        <ChevronDown
          size={14}
          aria-hidden="true"
          className={cn(
            'text-text-muted transition-transform duration-150 hidden sm:block',
            isOpen && 'rotate-180 text-text',
          )}
        />
      </button>

      {isOpen &&
        menuPos &&
        createPortal(
          <div
            ref={dropdownRef}
            role="menu"
            aria-orientation="vertical"
            data-testid="avatar-menu-dropdown"
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: `${menuPos.maxHeight}px`,
            }}
            className={cn(
              'fixed z-[100] rounded-xl bg-surface-elevated',
              'border border-border shadow-xl overflow-y-auto overflow-x-hidden',
              'animate-in fade-in zoom-in-95 duration-150',
            )}
          >
            {/* Tapping name/username opens Settings -> Profile */}
            <button
              type="button"
              role="menuitem"
              data-testid="avatar-menu-profile-btn"
              onClick={() => handleNavigate('/settings?tab=profile')}
              className="w-full p-3 border-b border-border bg-surface/60 hover:bg-surface-overlay transition-colors text-left flex items-center gap-2.5 min-h-[60px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            >
              <Avatar src={avatarUrl} name={displayName} size="md" className="ring-1 ring-border shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-text truncate">{displayName}</p>
                {profile?.username ? (
                  <p className="text-xs font-medium text-text-muted truncate">@{profile.username}</p>
                ) : !user ? (
                  <p className="text-xs text-text-muted truncate">
                    {t('auth.offlineMode', 'Offline Account')}
                  </p>
                ) : null}
              </div>
            </button>

            {/* Below 360px only: Hide/Show Balances moves into the avatar menu so the app name fits at 320px */}
            <div className="min-[360px]:hidden p-1.5 border-b border-border">
              <button
                type="button"
                role="menuitem"
                data-testid="avatar-menu-hide-balances-btn"
                onClick={() => {
                  setHideBalances(!hideBalances)
                  closeMenu(true)
                }}
                className="w-full flex items-center gap-2.5 px-2.5 min-h-[44px] rounded-lg text-left text-xs text-text hover:bg-surface-overlay transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                {hideBalances ? (
                  <EyeOff size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                ) : (
                  <Eye size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
                )}
                <span>
                  {hideBalances
                    ? t('settings.showBalances', 'Show balances')
                    : t('settings.hideBalances', 'Hide balances')}
                </span>
              </button>
            </div>

            {/* Phone sync status row (1 tap to SyncDiagnosticsModal) */}
            <div className="md:hidden p-1.5 border-b border-border">
              <button
                type="button"
                role="menuitem"
                data-testid="avatar-menu-sync-btn"
                onClick={() => {
                  setIsOpen(false)
                  setIsSyncModalOpen(true)
                }}
                className="w-full flex items-center gap-2.5 px-2.5 min-h-[44px] rounded-lg text-left text-xs hover:bg-surface-overlay transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                <SyncIcon
                  size={16}
                  className={cn('shrink-0', SYNC_TEXT_CLASS[syncStatus], syncStatus === 'syncing' && 'animate-spin')}
                  aria-hidden="true"
                />
                <span className={cn('font-medium truncate', SYNC_TEXT_CLASS[syncStatus])}>
                  {syncLabel}
                </span>
              </button>
            </div>

            {isAdmin && (
              <div className="p-1.5 border-b border-border">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="avatar-menu-admin-btn"
                  onClick={() => handleNavigate('/admin')}
                  className="w-full flex items-center gap-2.5 px-2.5 min-h-[44px] rounded-lg text-left text-xs text-text hover:bg-surface-overlay transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                >
                  <ShieldCheck size={16} className="text-text-muted shrink-0" aria-hidden="true" />
                  <span className="font-semibold">{t('admin.dashboard', 'Admin Dashboard')}</span>
                </button>
              </div>
            )}

            <div className="p-1.5">
              <button
                type="button"
                role="menuitem"
                data-testid="avatar-menu-signout-btn"
                onClick={() => void handleSignOut()}
                className="w-full flex items-center gap-2.5 px-2.5 min-h-[44px] rounded-lg text-left text-xs text-danger hover:bg-danger/10 transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                <LogOut size={16} className="shrink-0" aria-hidden="true" />
                <span>{t('auth.signOut', 'Sign Out')}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}

      {isSyncModalOpen && (
        <SyncDiagnosticsModal
          isOpen={isSyncModalOpen}
          onClose={() => setIsSyncModalOpen(false)}
        />
      )}
    </div>
  )
}
