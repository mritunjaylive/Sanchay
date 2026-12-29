import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  AlertTriangle,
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
import { SettingsRow } from '../components/SettingsRow'

export interface ProfileSectionProps {
  visibleRowIds: Set<string>
  isOnline: boolean
  hasEmailPassword: boolean
  isDeleting: boolean
  onOpenPasswordModal: () => void
  onSignOut: () => void
  onDeleteAccount: () => void
  onDirtyChange?: (dirty: boolean) => void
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

  return (
    <div className="space-y-4">
      {(showPhoto || showName) && (
        <Card className="rounded-2xl overflow-hidden">
          <form onSubmit={(e) => void handleSave(e)} className="divide-y divide-border/60">
            <div className="px-4 py-3.5 border-b border-border/60">
              <h2 className="text-sm sm:text-base font-bold text-text">
                {t('settings.sectionProfile', 'Profile')}
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                {t('settings.sectionProfileDesc', 'Photo, name, username, email, password, and account')}
              </p>
            </div>

            {(fileError || offlineNotice) && (
              <div className="px-4 pt-3 space-y-2">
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
              </div>
            )}

            {showPhoto && (
              <div className="p-4 flex flex-col sm:flex-row sm:items-center gap-4">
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
                    className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-primary text-primary-foreground shadow flex items-center justify-center hover:brightness-110 transition-all disabled:opacity-50"
                  >
                    <Camera size={14} aria-hidden="true" />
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
                      className="min-h-[44px] sm:min-h-[36px]"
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
                        className="min-h-[44px] sm:min-h-[36px] text-danger border-danger/30 hover:bg-danger/10"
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
            )}

            {showName && (
              <div className="p-4 space-y-3">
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
                <div className="flex items-center justify-end gap-2">
                  {isDirty && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isSaving}
                      onClick={() => {
                        setName(initialName)
                        setAvatarPreview(syncedAvatarUrl)
                        setPendingProcessed(null)
                        setDidRemoveAvatar(false)
                        setFileError(null)
                        setOfflineNotice(null)
                      }}
                      className="min-h-[44px] sm:min-h-[36px]"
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
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    {isSuccess && !isDirty
                      ? t('common.saved', 'Saved!')
                      : t('common.saveChanges', 'Save Changes')}
                  </Button>
                </div>
              </div>
            )}
          </form>
        </Card>
      )}

      {showUsername && (
        <div data-testid="settings-profile-username">
          <UsernameField />
        </div>
      )}

      {(showEmail || showPassword || showSignOut) && (
        <Card className="rounded-2xl divide-y divide-border/60 overflow-hidden">
          {showEmail && (
            <SettingsRow
              testId="profile-email-row"
              icon={<Mail size={16} />}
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
              icon={<KeyRound size={16} />}
              label={t('auth.password', 'Password')}
              value={
                hasEmailPassword
                  ? t('settings.changePasswordDesc', 'Update the password used to sign in to your account.')
                  : t('settings.setPasswordDesc', 'Set an email password so you can also sign in without OAuth or Magic Link.')
              }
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
              icon={<LogOut size={16} />}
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
        <Card className="rounded-2xl border-danger/30 overflow-hidden">
          <SettingsRow
            testId="profile-delete-row"
            danger
            icon={<AlertTriangle size={16} />}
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
