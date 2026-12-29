/**
 * features/auth/components/ChangeEmailModal.tsx
 *
 * Flagged email change modal (launched from Edit Profile when
 * `VITE_ENABLE_CHANGE_EMAIL=true`). Requires an online connection, password
 * re-entry, and respects the server-enforced 365-day limit.
 */

import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Mail, Lock, AlertCircle, CheckCircle2, WifiOff, Clock, ShieldAlert } from 'lucide-react'
import { Modal, Button, Input } from '../../../ui'
import { useAuthStore } from '../stores/authStore'
import {
  fetchEmailChangeEligibility,
  requestEmailChange,
  userHasEmailPassword,
  type EmailChangeEligibility,
} from '../lib/changeEmail'

export interface ChangeEmailModalProps {
  isOpen: boolean
  onClose: () => void
}

export function ChangeEmailModal({ isOpen, onClose }: ChangeEmailModalProps) {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)

  const [newEmail, setNewEmail] = useState('')
  const [password, setPassword] = useState('')
  const [eligibility, setEligibility] = useState<EmailChangeEligibility | null>(null)
  const [isLoadingEligibility, setIsLoadingEligibility] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)

  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false
  const hasPassword = userHasEmailPassword(user)

  useEffect(() => {
    if (!isOpen) return
    setNewEmail('')
    setPassword('')
    setErrorMsg(null)
    setPendingEmail(null)
    setEligibility(null)

    if (!online || !hasPassword) return
    let active = true
    setIsLoadingEligibility(true)
    void fetchEmailChangeEligibility().then((res) => {
      if (!active) return
      setEligibility(res)
      setIsLoadingEligibility(false)
    })
    return () => {
      active = false
    }
  }, [isOpen, online, hasPassword])

  const formatDate = (iso: string | null | undefined): string => {
    if (!iso) return ''
    const d = new Date(iso)
    if (!Number.isFinite(d.getTime())) return iso
    return d.toLocaleDateString(i18n.language || 'en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  }

  const isCooldown = Boolean(eligibility && !eligibility.eligible)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setIsSubmitting(true)
    try {
      const res = await requestEmailChange({
        user,
        newEmail,
        currentPassword: password,
      })
      if (!res.ok) {
        switch (res.error) {
          case 'offline':
            setErrorMsg(t('profile.changeEmailOffline', 'Connect to the internet to change your email.'))
            break
          case 'no_password':
            setErrorMsg(
              t(
                'profile.changeEmailSetPasswordFirst',
                'Set a password in Settings → Privacy & Security before changing your email.',
              ),
            )
            break
          case 'invalid_email':
            setErrorMsg(t('profile.changeEmailInvalid', 'Enter a valid email address.'))
            break
          case 'same_email':
            setErrorMsg(
              t('profile.changeEmailSame', 'New email must be different from your current email.'),
            )
            break
          case 'wrong_password':
            setErrorMsg(t('profile.changeEmailWrongPassword', 'Current password is incorrect.'))
            break
          case 'cooldown':
            setErrorMsg(
              t('profile.changeEmailCooldown', 'You can change your email again on {{date}}.', {
                date: formatDate(res.nextEligibleAt ?? eligibility?.nextEligibleAt),
              }),
            )
            break
          default:
            setErrorMsg(
              res.message || t('profile.changeEmailFailed', 'Could not request email change.'),
            )
        }
        return
      }
      setPendingEmail(res.newEmail)
      setPassword('')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('profile.changeEmailTitle', 'Change Email Address')}
      description={t(
        'profile.changeEmailDesc',
        'Both your current and new email addresses must confirm. You can change your email once every 365 days.',
      )}
      size="md"
    >
      {pendingEmail ? (
        <div className="space-y-4" data-testid="change-email-pending">
          <div className="flex items-start gap-2.5 rounded-xl border border-income/30 bg-income/10 p-3.5 text-xs text-text">
            <CheckCircle2 size={16} className="text-income shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                {t('profile.changeEmailPendingTitle', 'Confirmation emails sent')}
              </p>
              <p className="text-text-muted leading-relaxed">
                {t(
                  'profile.changeEmailPendingBody',
                  'We sent confirmation links to both {{current}} and {{next}}. Your email will update only after you confirm both links.',
                  { current: user?.email ?? '', next: pendingEmail },
                )}
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="primary" onClick={onClose} className="min-h-[44px] sm:min-h-[36px]">
              {t('common.done', 'Done')}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {!online && (
            <div
              role="status"
              data-testid="change-email-offline"
              className="flex items-center gap-2 rounded-xl border border-border bg-surface/60 p-3 text-xs text-text-muted"
            >
              <WifiOff size={15} className="shrink-0" aria-hidden="true" />
              <span>
                {t('profile.changeEmailOffline', 'Connect to the internet to change your email.')}
              </span>
            </div>
          )}

          {!hasPassword && (
            <div
              role="alert"
              data-testid="change-email-no-password"
              className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-text"
            >
              <ShieldAlert size={15} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {t(
                  'profile.changeEmailSetPasswordFirst',
                  'Set a password in Settings → Privacy & Security before changing your email.',
                )}
              </span>
            </div>
          )}

          {isCooldown && (
            <div
              role="status"
              data-testid="change-email-cooldown"
              className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-text"
            >
              <Clock size={15} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {t('profile.changeEmailCooldown', 'You can change your email again on {{date}}.', {
                  date: formatDate(eligibility?.nextEligibleAt),
                })}
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              data-testid="change-email-error"
              className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
            >
              <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <Input
            label={t('profile.currentEmail', 'Current Email')}
            value={user?.email ?? ''}
            leftIcon={<Mail size={15} />}
            disabled
            className="opacity-75 bg-surface/50"
          />

          <Input
            type="email"
            label={t('profile.newEmail', 'New Email Address')}
            placeholder="name@example.com"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            leftIcon={<Mail size={15} />}
            disabled={!online || !hasPassword || isCooldown || isSubmitting || isLoadingEligibility}
            required
          />

          <Input
            type="password"
            label={t('profile.confirmCurrentPassword', 'Current Password')}
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={<Lock size={15} />}
            disabled={!online || !hasPassword || isCooldown || isSubmitting || isLoadingEligibility}
            required
          />

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSubmitting}
              disabled={!online || !hasPassword || isCooldown || isLoadingEligibility}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {t('profile.changeEmailSubmit', 'Send Confirmation Links')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
