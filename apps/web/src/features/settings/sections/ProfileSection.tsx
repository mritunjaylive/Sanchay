import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  AlertTriangle,
  AtSign,
  Camera,
  Check,
  KeyRound,
  LogOut,
  Mail,
  Trash2,
  User,
  WifiOff,
} from 'lucide-react'
import { Avatar, Button, Card, Input } from '../../../ui'
import { useAuthStore } from '../../auth/stores/authStore'
import { extractUserFullName } from '../../auth/lib/userDisplayName'
import { useSyncedAvatar } from '../../auth/hooks/useSyncedAvatar'
import type { ProcessedAvatar } from '../../auth/lib/avatarService'
import { UsernameField } from '../../auth/components/UsernameField'
import { ChangeEmailModal } from '../../auth/components/ChangeEmailModal'
import { isChangeEmailEnabled } from '../../auth/lib/changeEmail'
import {
  SettingsRow,
  SettingsSubPageHeader,
  SettingsValueChevron,
} from '../components/SettingsRow'

export interface ProfileSectionProps {
  visibleRowIds: Set<string>
  isOnline: boolean
  hasEmailPassword: boolean
  isDeleting: boolean
  onOpenPasswordModal: () => void
  onSignOut: () => void
  onDeleteAccount: () => void
  onDirtyChange?: (dirty: boolean) => void
  activeSub?: string | null
  onOpenSub?: (sub: string) => void
  onBackSub?: () => void
}

export function ProfileSection({
  visibleRowIds,
  isOnline,
  hasEmailPassword,
  isDeleting,
  onOpenPasswordModal,
  onSignOut,
  onDeleteAccount,
  onDirtyChange,
  activeSub = null,
  onOpenSub,
  onBackSub,
}: ProfileSectionProps) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const profile = useAuthStore((s) => s.profile)
  const updateUserProfile = useAuthStore((s) => s.updateUserProfile)
  const syncedAvatarUrl = useSyncedAvatar()

  const initialName =
    profile?.displayName?.trim() || extractUserFullName(user) || ''

  const [name, setName] = useState(initialName)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(syncedAvatarUrl)
  const [pendingProcessed, setPendingProcessed] = useState<ProcessedAvatar | null>(null)
  const [didRemoveAvatar, setDidRemoveAvatar] = useState(false)
  const [isProcessingImage, setIsProcessingImage] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [isChangeEmailOpen, setIsChangeEmailOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const changeEmailEnabled = isChangeEmailEnabled()

  const isDirty =
    name.trim() !== initialName.trim() ||
    pendingProcessed !== null ||
    didRemoveAvatar

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    if (!isDirty) {
      setName(initialName)
      setAvatarPreview(syncedAvatarUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialName, syncedAvatarUrl])

  useEffect(() => {
    if (!isDirty) return
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty])

  const showPhoto = visibleRowIds.has('profile-photo')
  const showName = visibleRowIds.has('profile-name')
  const showUsername = visibleRowIds.has('profile-username')
  const showEmail = visibleRowIds.has('profile-email')
  const showChangeEmail = changeEmailEnabled && visibleRowIds.has('profile-change-email')
  const showPassword = visibleRowIds.has('profile-password')
  const showSignOut = visibleRowIds.has('profile-sign-out')
  const showDelete = visibleRowIds.has('profile-delete-account')

  if (
    !showPhoto &&
    !showName &&
    !showUsername &&
    !showEmail &&
    !showChangeEmail &&
    !showPassword &&
    !showSignOut &&
    !showDelete
  ) {
    return null
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null)
    setOfflineNotice(null)
    setIsSuccess(false)
    const file = e.target.files?.[0]
    if (!file) return

    setIsProcessingImage(true)
    try {
      const { processAvatarImage } = await import('../../auth/lib/avatarService')
      const processed = await processAvatarImage(file)
      setPendingProcessed(processed)
      setDidRemoveAvatar(false)
      setAvatarPreview(processed.dataUrl)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : ''
      if (message.includes('256 KB')) {
        setFileError(
          t(
            'profile.maxSizeExceeded',
            'Profile picture could not be compressed under 256 KB. Please pick another image.',
          ),
        )
      } else {
        setFileError(
          t(
            'profile.invalidImage',
            'Could not process this image. Please choose a JPG, PNG, or WebP file.',
          ),
        )
      }
      if (fileInputRef.current) fileInputRef.current.value = ''
    } finally {
      setIsProcessingImage(false)
    }
  }

  const handleRemoveAvatar = () => {
    setAvatarPreview(null)
    setPendingProcessed(null)
    setDidRemoveAvatar(true)
    setFileError(null)
    setOfflineNotice(null)
    setIsSuccess(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !isDirty) return

    setIsSaving(true)
    setFileError(null)
    setOfflineNotice(null)
    setIsSuccess(false)

    try {
      const trimmedName = name.trim()
      let profilePatch: { avatarPath?: string | null; avatarUpdatedAt?: string | null } | undefined
      let metadataAvatarArg: string | null | undefined = undefined
      let notice: string | null = null

      if (pendingProcessed) {
        const avatarService = await import('../../auth/lib/avatarService')
        if (isOnline) {
          try {
            const uploaded = await avatarService.uploadAvatarBlob(
              user.id,
              pendingProcessed,
              profile?.avatarPath,
            )
            profilePatch = {
              avatarPath: uploaded.path,
              avatarUpdatedAt: uploaded.updatedAt,
            }
            metadataAvatarArg = null
          } catch {
            avatarService.savePendingOfflineAvatar(user.id, pendingProcessed)
            notice = t(
              'profile.savedOffline',
              "Photo saved on this device. It will upload when you're back online.",
            )
          }
        } else {
          avatarService.savePendingOfflineAvatar(user.id, pendingProcessed)
          notice = t(
            'profile.savedOffline',
            "Photo saved on this device. It will upload when you're back online.",
          )
        }
      } else if (didRemoveAvatar) {
        const avatarService = await import('../../auth/lib/avatarService')
        const removed = await avatarService.removeAvatarLocallyAndQueue(
          user.id,
          profile?.avatarPath,
        )
        profilePatch = {
          avatarPath: null,
          avatarUpdatedAt: removed.updatedAt,
        }
        metadataAvatarArg = null
        if (removed.queued) {
          notice = t(
            'profile.removedOffline',
            "Photo removed on this device. Cloud removal will finish when you're back online.",
          )
        }
      }

      const res = await updateUserProfile(trimmedName, metadataAvatarArg, profilePatch)
      if (res.error) {
        setFileError(res.error)
      } else {
        setPendingProcessed(null)
        setDidRemoveAvatar(false)
        setIsSuccess(true)
        if (notice) setOfflineNotice(notice)
      }
    } catch {
      setFileError(t('common.error', 'Something went wrong'))
    } finally {
      setIsSaving(false)
    }
  }

  // Sub-page: Photo (keeps exact current automatic crop — no new crop preview feature)
  if (activeSub === 'photo' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('profile.uploadPhoto', 'Profile photo')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <form onSubmit={(e) => void handleSave(e)} className="p-4 space-y-4">
            {fileError && (
              <div
                role="alert"
                className="p-3 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2 text-danger text-xs"
              >
                <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
                <span>{fileError}</span>
              </div>
            )}
            {offlineNotice && (
              <div
                role="status"
                className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-center gap-2 text-text text-xs"
              >
                <WifiOff size={15} className="shrink-0 text-warning" aria-hidden="true" />
                <span>{offlineNotice}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="relative self-start shrink-0">
                <Avatar
                  src={avatarPreview}
                  name={name || user?.email || 'User'}
                  size={72}
                  className="ring-2 ring-primary/20 shadow-sm"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessingImage || isSaving}
                  aria-label={t('profile.uploadPic', 'Upload Profile Picture')}
                  className="absolute -bottom-1 -right-1 w-10 h-10 rounded-full bg-primary text-primary-foreground shadow flex items-center justify-center hover:brightness-110 transition-all disabled:opacity-50"
                >
                  <Camera size={15} aria-hidden="true" />
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />

              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<Camera size={14} />}
                    isLoading={isProcessingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px]"
                  >
                    {isProcessingImage
                      ? t('profile.processing', 'Preparing photo…')
                      : avatarPreview
                        ? t('profile.changePhoto', 'Change Photo')
                        : t('profile.uploadPhoto', 'Upload Photo')}
                  </Button>
                  {avatarPreview && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash2 size={14} />}
                      onClick={handleRemoveAvatar}
                      className="min-h-[44px] text-danger border-danger/30 hover:bg-danger/10"
                    >
                      {t('common.remove', 'Remove')}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-text-muted leading-snug">
                  {t(
                    'profile.sizeLimitNote',
                    'JPG, PNG, or WebP. Automatically cropped to 256×256 and synced across devices (max 256 KB).',
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
              {isDirty && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => {
                    setAvatarPreview(syncedAvatarUrl)
                    setPendingProcessed(null)
                    setDidRemoveAvatar(false)
                    setFileError(null)
                    setOfflineNotice(null)
                  }}
                  className="min-h-[44px]"
                >
                  {t('common.cancel', 'Cancel')}
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSaving}
                disabled={!isDirty || isProcessingImage}
                leftIcon={isSuccess && !isDirty ? <Check size={15} /> : undefined}
                data-testid="profile-save-btn"
                className="min-h-[44px]"
              >
                {isSuccess && !isDirty
                  ? t('common.saved', 'Saved!')
                  : t('common.saveChanges', 'Save Changes')}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    )
  }

  // Sub-page: Full name
  if (activeSub === 'name' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('profile.fullName', 'Full name')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <form onSubmit={(e) => void handleSave(e)} className="p-4 space-y-4">
            {fileError && (
              <div
                role="alert"
                className="p-3 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2 text-danger text-xs"
              >
                <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
                <span>{fileError}</span>
              </div>
            )}
            <Input
              label={t('profile.fullName', 'Full Name / Display Name')}
              placeholder="e.g. Mritunjay Pandey"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setIsSuccess(false)
              }}
              leftIcon={<User size={16} />}
              required
            />
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
              {isDirty && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => {
                    setName(initialName)
                    setFileError(null)
                  }}
                  className="min-h-[44px]"
                >
                  {t('common.cancel', 'Cancel')}
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSaving}
                disabled={!isDirty}
                leftIcon={isSuccess && !isDirty ? <Check size={15} /> : undefined}
                data-testid="profile-save-btn"
                className="min-h-[44px]"
              >
                {isSuccess && !isDirty
                  ? t('common.saved', 'Saved!')
                  : t('common.saveChanges', 'Save Changes')}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    )
  }

  // Sub-page: Username
  if (activeSub === 'username' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('profile.usernameLabel', 'Username')}
          onBack={onBackSub}
        />
        <div data-testid="settings-profile-username">
          <UsernameField />
        </div>
      </div>
    )
  }

  const displayName = initialName || user?.email?.split('@')[0] || t('profile.defaultName', 'My Profile')

  return (
    <div className="space-y-4">
      {/* Compact Profile Identity Card (matches profile-phone.png) */}
      {(showPhoto || showName || showUsername) && (
        <Card className="rounded-[16px] p-4 flex items-center gap-3.5">
          <Avatar
            src={syncedAvatarUrl}
            name={displayName}
            size={52}
            className="ring-1 ring-border shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold text-text truncate">{displayName}</p>
            <p className="text-xs text-text-muted truncate">
              {profile?.username ? `@${profile.username}` : user?.email || t('auth.offlineMode', 'Offline Account')}
            </p>
          </div>
        </Card>
      )}

      {(showPhoto || showName || showUsername || showEmail || showPassword || showSignOut) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showPhoto && (
            <SettingsRow
              testId="profile-photo-row"
              icon={<Camera size={17} />}
              label={t('profile.uploadPhoto', 'Profile photo')}
              onClick={() => onOpenSub?.('photo')}
              action={<SettingsValueChevron />}
            />
          )}

          {showName && (
            <SettingsRow
              testId="profile-name-row"
              icon={<User size={17} />}
              label={t('profile.fullName', 'Full name')}
              onClick={() => onOpenSub?.('name')}
              action={<SettingsValueChevron value={initialName || t('settings.notSet', 'Not set')} />}
            />
          )}

          {showUsername && (
            <SettingsRow
              testId="settings-profile-username"
              icon={<AtSign size={17} />}
              label={t('profile.usernameLabel', 'Username')}
              needsInternet={!isOnline}
              onClick={() => onOpenSub?.('username')}
              action={
                <SettingsValueChevron
                  value={profile?.username ? `@${profile.username}` : t('settings.notSet', 'Not set')}
                />
              }
            />
          )}

          {showEmail && (
            <SettingsRow
              testId="profile-email-row"
              icon={<Mail size={17} />}
              label={t('auth.email', 'Email address')}
              value={user?.email || t('auth.offlineMode', 'Offline Account')}
              info={t('profile.emailManaged', 'Email is associated with your authentication account.')}
              needsInternet={showChangeEmail && !isOnline}
              action={
                showChangeEmail ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!isOnline}
                    data-testid="open-change-email-btn"
                    onClick={() => setIsChangeEmailOpen(true)}
                    className="min-h-[44px] sm:min-h-[36px] text-xs whitespace-nowrap"
                  >
                    {t('profile.changeEmailBtn', 'Change email')}
                  </Button>
                ) : undefined
              }
            />
          )}

          {showPassword && (
            <SettingsRow
              testId="profile-password-row"
              icon={<KeyRound size={17} />}
              label={t('auth.password', 'Password')}
              needsInternet={!isOnline}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!isOnline}
                  onClick={onOpenPasswordModal}
                  data-testid="profile-password-btn"
                  className="min-h-[44px] sm:min-h-[36px] text-xs whitespace-nowrap"
                >
                  {hasEmailPassword
                    ? t('auth.changePassword', 'Change Password')
                    : t('auth.setPassword', 'Set Password')}
                </Button>
              }
            />
          )}

          {showSignOut && (
            <SettingsRow
              testId="profile-sign-out-row"
              icon={<LogOut size={17} />}
              label={t('settings.signOut', 'Sign Out')}
              value={t('settings.signOutDeviceDesc', 'Sign out from this device.')}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onSignOut}
                  data-testid="profile-sign-out-btn"
                  className="min-h-[44px] sm:min-h-[36px] text-xs whitespace-nowrap"
                >
                  {t('settings.signOut', 'Sign Out')}
                </Button>
              }
            />
          )}
        </Card>
      )}

      {showDelete && (
        <Card className="rounded-[16px] border-danger/30 overflow-hidden">
          <SettingsRow
            testId="profile-delete-row"
            danger
            icon={<AlertTriangle size={17} />}
            label={t('settings.deleteAccount', 'Delete Account')}
            warning={t(
              'settings.deleteAccountPermanentWarning',
              'This permanently deletes your account and erases all cloud and local financial data (accounts, transactions, categories, budgets, loans, and profile). This cannot be undone.',
            )}
            needsInternet={!isOnline}
            action={
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={isDeleting}
                disabled={!isOnline}
                onClick={onDeleteAccount}
                data-testid="profile-delete-btn"
                className="min-h-[44px] sm:min-h-[36px] text-xs whitespace-nowrap"
              >
                {t('settings.deleteAccount', 'Delete Account')}
              </Button>
            }
          />
        </Card>
      )}

      {changeEmailEnabled && (
        <ChangeEmailModal
          isOpen={isChangeEmailOpen}
          onClose={() => setIsChangeEmailOpen(false)}
        />
      )}
    </div>
  )
}
