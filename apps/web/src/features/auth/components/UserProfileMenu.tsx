import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown,
  Settings,
  HelpCircle,
  LogOut,
  UserCheck,
  ShieldCheck,
} from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { extractUserFullName } from '../lib/userDisplayName'
import { useSyncedAvatar } from '../hooks/useSyncedAvatar'
import { Avatar, Badge, confirmDialog } from '../../../ui'

const EditProfileModal = lazy(() =>
  import('./EditProfileModal').then((m) => ({ default: m.EditProfileModal })),
)
import { cn } from '../../../lib/cn'

export function UserProfileMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const user = useAuthStore((s) => s.session?.user)
  const isAdmin = user?.app_metadata?.['role'] === 'admin'
  const profile = useAuthStore((s) => s.profile)
  const signOut = useAuthStore((s) => s.signOut)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const displayName =
    profile?.displayName?.trim() ||
    extractUserFullName(user) ||
    user?.email?.split('@')[0] ||
    t('profile.defaultName', 'My Profile')

  const avatarUrl = useSyncedAvatar()

  const handleNavigate = (path: string) => {
    setIsOpen(false)
    navigate(path)
  }

  const handleSignOut = async () => {
    setIsOpen(false)
    const result = await signOut()
    if (!result.ok) {
      const proceed = await confirmDialog({
        title: t('settings.unsyncedChangesTitle', 'Unsynced changes'),
        message: `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
        confirmLabel: t('settings.signOutAnyway', 'Sign out anyway'),
        variant: 'danger',
      })
      if (!proceed) return
      await signOut({ discardUnsynced: true })
    }
    navigate('/auth/sign-in')
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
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
        <Avatar
          src={avatarUrl}
          name={displayName}
          size="sm"
          className="ring-1 ring-border"
        />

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

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          className={cn(
            'absolute right-0 mt-1.5 w-64 rounded-xl bg-surface-elevated',
            'border border-border shadow-xl z-50 overflow-hidden',
            'animate-in fade-in zoom-in-95 duration-150',
          )}
        >
          {/* User Identity Header */}
          <div className="p-3 border-b border-border bg-surface/60">
            <div className="flex items-center gap-2.5">
              <Avatar src={avatarUrl} name={displayName} size="md" className="ring-1 ring-border" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-text truncate">{displayName}</p>
                {profile?.username && (
                  <p className="text-xs font-medium text-primary truncate">@{profile.username}</p>
                )}
                <p className="text-xs text-text-muted truncate">
                  {user?.email || t('auth.offlineMode', 'Offline Account')}
                </p>
                <div className="mt-1 flex items-center gap-1.5">
                  {profile?.baseCurrency && (
                    <Badge variant="neutral" size="sm" className="font-mono text-xs">
                      {profile.baseCurrency}
                    </Badge>
                  )}
                  {profile?.locale && (
                    <Badge variant="neutral" size="sm" className="text-xs">
                      {profile.locale.toUpperCase()}
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Account-only Actions (zero navigation duplication) */}
          <div className="p-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsOpen(false)
                setIsEditProfileOpen(true)
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-text hover:bg-surface-overlay transition-colors"
            >
              <UserCheck size={15} className="text-text-muted shrink-0" />
              <span className="font-medium">{t('profile.editOption', 'Edit Profile')}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => handleNavigate('/settings')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-text hover:bg-surface-overlay transition-colors"
            >
              <Settings size={15} className="text-text-muted shrink-0" />
              <span className="font-medium">{t('nav.settings', 'Settings')}</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => handleNavigate('/admin')}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-primary hover:bg-primary/10 transition-colors"
              >
                <ShieldCheck size={15} className="text-primary shrink-0" />
                <span className="font-semibold">{t('admin.dashboard', 'Admin Dashboard')}</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => handleNavigate('/help')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-text hover:bg-surface-overlay transition-colors"
            >
              <HelpCircle size={15} className="text-text-muted shrink-0" />
              <span className="font-medium">{t('help.title', 'Help & FAQ')}</span>
            </button>
          </div>

          <div className="border-t border-border" />

          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-danger hover:bg-danger/10 transition-colors font-medium"
            >
              <LogOut size={15} className="shrink-0" />
              <span>{t('auth.signOut', 'Sign Out')}</span>
            </button>
          </div>
        </div>
      )}

      {isEditProfileOpen && (
        <Suspense
          fallback={
            <div
              role="status"
              aria-live="polite"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
            >
              <div className="rounded-xl bg-surface-elevated border border-border px-4 py-3 text-xs font-medium text-text shadow-xl">
                {t('common.loading', 'Loading…')}
              </div>
            </div>
          }
        >
          <EditProfileModal
            isOpen={isEditProfileOpen}
            onClose={() => setIsEditProfileOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
