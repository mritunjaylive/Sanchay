import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Eye, EyeOff, Lock } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { Button, Input, Modal, toast } from '../../../ui'

interface ChangePasswordModalProps {
  isOpen: boolean
  onClose: () => void
}

export function ChangePasswordModal({ isOpen, onClose }: ChangePasswordModalProps) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const updatePassword = useAuthStore((s) => s.updatePassword)

  const hasEmailPasswordProvider = Boolean(
    user?.app_metadata?.providers?.includes('email') ||
      user?.identities?.some((i) => i.provider === 'email'),
  )

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true)
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setShowCurrent(false)
    setShowNew(false)
    setShowConfirm(false)
    setFormError(null)
    setIsSaving(false)
  }, [isOpen])

  const isOffline = !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setFormError(
        t('auth.offlinePasswordNotice', 'You need an internet connection to update your password.'),
      )
      return
    }

    if (hasEmailPasswordProvider && !currentPassword) {
      setFormError(t('auth.currentPasswordRequired', 'Please enter your current password'))
      return
    }

    if (newPassword.length < 8) {
      setFormError(t('auth.newPasswordMinLength', 'Password must be at least 8 characters'))
      return
    }

    if (newPassword !== confirmPassword) {
      setFormError(t('auth.passwordMismatch', 'Passwords do not match'))
      return
    }

    setIsSaving(true)
    try {
      if (hasEmailPasswordProvider) {
        if (!user?.email) {
          setFormError(t('auth.errors.unknown', 'Something went wrong. Please try again.'))
          return
        }
        const { supabase } = await import('../../../lib/supabase')
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: currentPassword,
        })
        if (signInErr) {
          setFormError(t('auth.incorrectCurrentPassword', 'Current password is incorrect'))
          return
        }
      }

      const { error: updateErr } = await updatePassword(newPassword)
      if (updateErr) {
        setFormError(updateErr)
        return
      }

      toast.success(t('auth.passwordUpdated', 'Password updated successfully'))
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSaving) onClose()
      }}
      title={
        hasEmailPasswordProvider
          ? t('auth.changePassword', 'Change Password')
          : t('auth.setPassword', 'Set Password')
      }
      size="sm"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {isOffline && (
          <div
            role="status"
            className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-center gap-2.5 text-warning text-xs font-medium"
          >
            <AlertCircle size={16} className="shrink-0" />
            <span>
              {t(
                'auth.offlinePasswordNotice',
                'You need an internet connection to update your password.',
              )}
            </span>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="p-3 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2 text-danger text-xs font-medium"
          >
            <AlertCircle size={16} className="shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {hasEmailPasswordProvider && (
          <Input
            type={showCurrent ? 'text' : 'password'}
            label={t('auth.currentPassword', 'Current Password')}
            placeholder="••••••••"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            leftIcon={<Lock size={16} />}
            rightIcon={
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="text-text-muted hover:text-text focus:outline-none"
                aria-label={
                  showCurrent
                    ? t('auth.hidePassword', 'Hide password')
                    : t('auth.showPassword', 'Show password')
                }
              >
                {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            }
            required
            autoComplete="current-password"
          />
        )}

        <Input
          type={showNew ? 'text' : 'password'}
          label={t('auth.newPassword', 'New Password')}
          placeholder="••••••••"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          leftIcon={<Lock size={16} />}
          rightIcon={
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="text-text-muted hover:text-text focus:outline-none"
              aria-label={
                showNew
                  ? t('auth.hidePassword', 'Hide password')
                  : t('auth.showPassword', 'Show password')
              }
            >
              {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          }
          minLength={8}
          required
          autoComplete="new-password"
        />

        <Input
          type={showConfirm ? 'text' : 'password'}
          label={t('auth.confirmNewPassword', 'Confirm New Password')}
          placeholder="••••••••"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          leftIcon={<Lock size={16} />}
          rightIcon={
            <button
              type="button"
              onClick={() => setShowConfirm((v) => !v)}
              className="text-text-muted hover:text-text focus:outline-none"
              aria-label={
                showConfirm
                  ? t('auth.hidePassword', 'Hide password')
                  : t('auth.showPassword', 'Show password')
              }
            >
              {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          }
          minLength={8}
          required
          autoComplete="new-password"
        />

        <div className="flex justify-end gap-2.5 pt-3 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSaving}
            disabled={isOffline || isSaving}
          >
            {hasEmailPasswordProvider
              ? t('auth.changePassword', 'Change Password')
              : t('auth.setPassword', 'Set Password')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
