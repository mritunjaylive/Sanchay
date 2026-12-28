import React, { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Trash2, Mail, User, AlertCircle, Check, WifiOff } from 'lucide-react'
import { Modal, Button, Input, Avatar } from '../../../ui'
import { useAuthStore } from '../stores/authStore'
import { extractUserFullName } from '../lib/userDisplayName'
import { useSyncedAvatar } from '../hooks/useSyncedAvatar'
import type { ProcessedAvatar } from '../lib/avatarService'
import { UsernameField } from './UsernameField'
import { ChangeEmailModal } from './ChangeEmailModal'
import { isChangeEmailEnabled } from '../lib/changeEmail'

export interface EditProfileModalProps {
  isOpen: boolean
  onClose: () => void
}

export function EditProfileModal({ isOpen, onClose }: EditProfileModalProps) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const profile = useAuthStore((s) => s.profile)
  const updateUserProfile = useAuthStore((s) => s.updateUserProfile)
  const syncedAvatarUrl = useSyncedAvatar()

  const initialName =
    profile?.displayName?.trim() ||
    extractUserFullName(user) ||
    ''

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

  useEffect(() => {
    if (isOpen) {
      setName(initialName)
      setAvatarPreview(syncedAvatarUrl)
      setPendingProcessed(null)
      setDidRemoveAvatar(false)
      setIsProcessingImage(false)
      setFileError(null)
      setOfflineNotice(null)
      setIsSuccess(false)
    }
  }, [isOpen, initialName, syncedAvatarUrl])

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null)
    setOfflineNotice(null)
    const file = e.target.files?.[0]
    if (!file) return

    setIsProcessingImage(true)
    try {
      const { processAvatarImage } = await import('../lib/avatarService')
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
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return

    setIsSaving(true)
    setFileError(null)
    setOfflineNotice(null)

    try {
      const trimmedName = name.trim()
      let profilePatch: { avatarPath?: string | null; avatarUpdatedAt?: string | null } | undefined
      let metadataAvatarArg: string | null | undefined = undefined
      let notice: string | null = null

      if (pendingProcessed) {
        const avatarService = await import('../lib/avatarService')
        const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false
        if (online) {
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
            // Clear any legacy avatar_url from JWT user_metadata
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
        const avatarService = await import('../lib/avatarService')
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
        setIsSuccess(true)
        if (notice) {
          setOfflineNotice(notice)
          setTimeout(() => {
            onClose()
          }, 1600)
        } else {
          setTimeout(() => {
            onClose()
          }, 600)
        }
      }
    } catch {
      setFileError(t('common.error', 'Failed to update profile. Please try again.'))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('profile.editTitle', 'Edit Profile')}
      description={t('profile.editDesc', 'Update your personal details and profile picture.')}
      size="md"
    >
      <form onSubmit={handleSave} className="space-y-5">
        {fileError && (
          <div className="p-3 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2.5 text-danger text-xs">
            <AlertCircle size={16} className="shrink-0" />
            <span>{fileError}</span>
          </div>
        )}

        {offlineNotice && (
          <div
            role="status"
            className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-center gap-2.5 text-text text-xs"
          >
            <WifiOff size={16} className="shrink-0 text-warning" />
            <span>{offlineNotice}</span>
          </div>
        )}

        {/* Profile Picture Upload Section */}
        <div className="flex flex-col items-center justify-center py-2 text-center">
          <div className="relative group">
            <Avatar
              src={avatarPreview}
              name={name || user?.email || 'User'}
              size={80}
              className="ring-4 ring-primary/20 shadow-md"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isProcessingImage || isSaving}
              className="absolute bottom-0 right-0 p-2 rounded-full bg-primary text-primary-foreground shadow-lg hover:scale-105 transition-transform disabled:opacity-50"
              title={t('profile.uploadPic', 'Upload Profile Picture')}
              aria-label={t('profile.uploadPic', 'Upload Profile Picture')}
            >
              <Camera size={14} />
            </button>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={(e) => {
              void handleFileChange(e)
            }}
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
          />

          <div className="mt-3 flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Camera size={13} />}
              isLoading={isProcessingImage}
              onClick={() => fileInputRef.current?.click()}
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
                className="text-danger border-danger/30 hover:bg-danger/10"
                leftIcon={<Trash2 size={13} />}
                onClick={handleRemoveAvatar}
              >
                {t('common.remove', 'Remove')}
              </Button>
            )}
          </div>
          <span className="text-xs text-text-muted mt-1.5">
            {t(
              'profile.sizeLimitNote',
              'JPG, PNG, or WebP. Automatically cropped to 256×256 and synced across devices (max 256 KB).',
            )}
          </span>
        </div>

        {/* Name input */}
        <Input
          label={t('profile.fullName', 'Full Name / Display Name')}
          placeholder="e.g. Mritunjay Pandey"
          value={name}
          onChange={(e) => setName(e.target.value)}
          leftIcon={<User size={16} />}
          required
        />

        {/* Username claim / change & exact lookup */}
        <UsernameField />

        {/* Email input (Display / Info) */}
        <div>
          <Input
            label={t('auth.email', 'Email Address')}
            value={user?.email || t('auth.offlineMode', 'Offline Account')}
            leftIcon={<Mail size={16} />}
            disabled
            className="opacity-75 cursor-not-allowed bg-surface/50"
          />
          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="text-xs text-text-muted">
              {t('profile.emailManaged', 'Email is associated with your authentication account.')}
            </p>
            {changeEmailEnabled && user?.email && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="open-change-email-btn"
                onClick={() => setIsChangeEmailOpen(true)}
                className="text-xs min-h-[44px] sm:min-h-[32px] px-2 shrink-0 whitespace-nowrap"
              >
                {t('profile.changeEmailBtn', 'Change email')}
              </Button>
            )}
          </div>
        </div>

        {/* Modal Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSaving}
            disabled={isProcessingImage}
            leftIcon={isSuccess ? <Check size={16} /> : undefined}
          >
            {isSuccess ? t('common.saved', 'Saved!') : t('common.saveChanges', 'Save Changes')}
          </Button>
        </div>
      </form>
      {changeEmailEnabled && (
        <ChangeEmailModal
          isOpen={isChangeEmailOpen}
          onClose={() => setIsChangeEmailOpen(false)}
        />
      )}
    </Modal>
  )
}
