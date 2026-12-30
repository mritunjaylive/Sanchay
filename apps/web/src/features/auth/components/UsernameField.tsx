/**
 * features/auth/components/UsernameField.tsx
 *
 * Self-contained username claim / change control rendered inside EditProfileModal.
 * - Live format validation via @sanchay/shared (no reserved list in bundle).
 * - Requires connection; disables claim/change offline with a clear notice.
 * - Shows 90-day next eligible date after the first claim.
 * - Neutral "not available" message for taken or reserved names.
 * - Includes the "Find a user" button (Edit Profile only) to open UsernameLookupDialog.
 */

import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { AtSign, Check, AlertCircle, AlertTriangle, ArrowDown, ArrowRight, Search, WifiOff, Clock } from 'lucide-react'
import {
  USERNAME_CHANGE_COOLDOWN_DAYS,
  getNextUsernameEligibleAt,
  isUsernameChangeEligible,
  normalizeUsernameInput,
  validateUsernameFormat,
  type UsernameFormatError,
} from '@sanchay/shared'
import { Button, Input, Modal } from '../../../ui'
import { useAuthStore } from '../stores/authStore'
import { claimOrChangeUsername } from '../lib/usernameService'
import { UsernameLookupDialog } from './UsernameLookupDialog'

function formatErrorMessage(
  t: (k: string, fallback: string) => string,
  reason: UsernameFormatError,
): string {
  switch (reason) {
    case 'too_short':
      return t('profile.usernameErrShort', 'Use at least 3 characters.')
    case 'too_long':
      return t('profile.usernameErrLong', 'Use at most 20 characters.')
    case 'must_start_with_letter':
      return t('profile.usernameErrStart', 'Must start with a letter (a-z).')
    case 'no_trailing_underscore':
      return t('profile.usernameErrTrailing', 'Cannot end with an underscore.')
    case 'no_double_underscore':
      return t('profile.usernameErrDouble', 'Cannot contain double underscores (__).')
    case 'invalid_chars':
    default:
      return t('profile.usernameErrChars', 'Use only lowercase letters, numbers, and underscores.')
  }
}

export function UsernameField() {
  const { t, i18n } = useTranslation()
  const profile = useAuthStore((s) => s.profile)
  const currentUsername = profile?.username ?? null
  const usernameChangedAt = profile?.usernameChangedAt ?? null

  const [input, setInput] = useState(currentUsername ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [isLookupOpen, setIsLookupOpen] = useState(false)
  const [pendingUsername, setPendingUsername] = useState<string | null>(null)

  useEffect(() => {
    setInput(currentUsername ?? '')
  }, [currentUsername])

  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false
  const normalized = normalizeUsernameInput(input)
  const isUnchanged = Boolean(currentUsername) && normalized === currentUsername
  const eligible = isUsernameChangeEligible(usernameChangedAt)
  const nextEligibleDate = getNextUsernameEligibleAt(usernameChangedAt)
  const formattedNextDate = nextEligibleDate
    ? nextEligibleDate.toLocaleDateString(i18n.language || 'en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null

  const formatCheck = input.trim().length > 0 ? validateUsernameFormat(input) : null
  const canSubmit =
    online &&
    eligible &&
    !isSaving &&
    !isUnchanged &&
    formatCheck !== null &&
    formatCheck.ok

  const handleRequestConfirm = () => {
    setErrorMsg(null)
    setSuccessMsg(null)

    if (!online || !eligible || isSaving) return

    const check = validateUsernameFormat(input)
    if (!check.ok) {
      setErrorMsg(formatErrorMessage(t, check.reason))
      return
    }
    if (currentUsername && check.value === currentUsername) return

    setPendingUsername(check.value)
  }

  const handleConfirmClaim = async () => {
    if (!pendingUsername || isSaving) return
    const targetUsername = pendingUsername
    setErrorMsg(null)
    setSuccessMsg(null)
    setIsSaving(true)
    try {
      const res = await claimOrChangeUsername(targetUsername)
      setPendingUsername(null)
      if (!res.ok) {
        switch (res.error) {
          case 'not_available':
            setErrorMsg(
              t('profile.usernameNotAvailable', 'This username is not available.'),
            )
            break
          case 'cooldown': {
            const d = res.nextEligibleAt ? new Date(res.nextEligibleAt) : nextEligibleDate
            const label = d
              ? d.toLocaleDateString(i18n.language || 'en-IN', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })
              : ''
            setErrorMsg(
              t('profile.usernameCooldown', 'You can change your username again on {{date}}.', {
                date: label,
              }),
            )
            break
          }
          case 'rate_limited':
            setErrorMsg(
              t(
                'profile.usernameRateLimited',
                'Too many username attempts. Please try again in an hour.',
              ),
            )
            break
          case 'invalid_format':
            setErrorMsg(
              t(
                'profile.usernameErrChars',
                'Use only lowercase letters, numbers, and underscores.',
              ),
            )
            break
          case 'offline':
            setErrorMsg(
              t(
                'profile.usernameOffline',
                'Connect to the internet to claim or change your username.',
              ),
            )
            break
          default:
            setErrorMsg(
              t('profile.usernameFailed', 'Could not update username. Please try again.'),
            )
        }
        return
      }

      setInput(res.username)
      setSuccessMsg(
        t('profile.usernameSaved', 'Username saved as @{{username}}.', {
          username: res.username,
        }),
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface/40 p-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <AtSign size={14} className="text-primary shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-text">
            {t('profile.usernameLabel', 'Username')}
          </span>
          {currentUsername && (
            <span
              data-testid="current-username-badge"
              className="text-xs font-medium text-primary truncate"
            >
              @{currentUsername}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leftIcon={<Search size={13} />}
          onClick={() => setIsLookupOpen(true)}
          data-testid="open-username-lookup-btn"
          className="text-xs min-h-[44px] sm:min-h-[32px] px-2.5 whitespace-nowrap"
        >
          {t('profile.findUserBtn', 'Find a user')}
        </Button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-start gap-2">
        <div className="flex-1 min-w-0">
          <Input
            aria-label={t('profile.usernameLabel', 'Username')}
            placeholder={t('profile.usernamePlaceholder', 'e.g. raj_kumar')}
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setErrorMsg(null)
              setSuccessMsg(null)
            }}
            leftIcon={<AtSign size={15} />}
            disabled={!online || !eligible || isSaving}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRequestConfirm}
          isLoading={isSaving}
          disabled={!canSubmit}
          data-testid="claim-username-btn"
          className="min-h-[44px] sm:min-h-[40px] shrink-0 whitespace-nowrap"
        >
          {currentUsername
            ? t('profile.usernameChangeBtn', 'Change')
            : t('profile.usernameClaimBtn', 'Claim')}
        </Button>
      </div>

      {!online && (
        <p className="flex items-center gap-1.5 text-xs text-text-muted">
          <WifiOff size={13} className="shrink-0" aria-hidden="true" />
          <span>
            {t('settings.needsInternet', 'Needs internet')} ·{' '}
            {t(
              'profile.usernameOffline',
              'Connect to the internet to claim or change your username.',
            )}
          </span>
        </p>
      )}

      {online && !eligible && formattedNextDate && (
        <p className="flex items-center gap-1.5 text-xs text-text-muted">
          <Clock size={13} className="shrink-0" aria-hidden="true" />
          <span>
            {t('profile.usernameCooldown', 'You can change your username again on {{date}}.', {
              date: formattedNextDate,
            })}
          </span>
        </p>
      )}

      {formatCheck && !formatCheck.ok && !isUnchanged && (
        <p className="text-xs text-danger" role="alert">
          {formatErrorMessage(t, formatCheck.reason)}
        </p>
      )}

      {errorMsg && (
        <p
          className="flex items-center gap-1.5 text-xs text-danger"
          role="alert"
          data-testid="username-error"
        >
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </p>
      )}

      {successMsg && (
        <p
          className="flex items-center gap-1.5 text-xs text-income"
          role="status"
          data-testid="username-success"
        >
          <Check size={13} className="shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </p>
      )}

      <p className="text-xs text-text-muted leading-snug">
        {t(
          'profile.usernameHint',
          'Optional public name for invitations. Sign-in stays email-only. First claim is free, then once every 90 days.',
        )}
      </p>

      <Modal
        isOpen={pendingUsername !== null}
        onClose={() => {
          if (!isSaving) setPendingUsername(null)
        }}
        title={t('profile.usernameConfirmTitle', 'Confirm username change')}
        size="sm"
      >
        <div className="space-y-4" data-testid="username-confirm-dialog">
          <div className="rounded-xl border border-border bg-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-text-muted">
                {t('profile.usernameConfirmCurrent', 'Current username')}
              </p>
              <p
                data-testid="username-confirm-old"
                className="text-lg sm:text-xl font-bold text-text break-all"
              >
                {currentUsername
                  ? `@${currentUsername}`
                  : t('profile.usernameConfirmNone', 'None')}
              </p>
            </div>
            <ArrowDown
              size={18}
              className="text-text-muted shrink-0 sm:hidden mx-auto"
              aria-hidden="true"
            />
            <ArrowRight
              size={18}
              className="text-text-muted shrink-0 hidden sm:block"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 sm:text-right">
              <p className="text-xs text-text-muted">
                {t('profile.usernameConfirmNew', 'New username')}
              </p>
              <p
                data-testid="username-confirm-new"
                className="text-lg sm:text-xl font-bold text-primary break-all"
              >
                @{pendingUsername ?? ''}
              </p>
            </div>
          </div>

          <div
            role="note"
            className="rounded-xl border border-warning/30 bg-warning/10 p-3 flex items-start gap-2.5 text-xs text-text leading-relaxed"
          >
            <AlertTriangle size={16} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {(() => {
                const lockUntil = getNextUsernameEligibleAt(new Date().toISOString())
                const lockDateLabel = lockUntil
                  ? lockUntil.toLocaleDateString(i18n.language || 'en-IN', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })
                  : ''
                return currentUsername
                  ? t('profile.usernameConfirmLockExisting', {
                      days: USERNAME_CHANGE_COOLDOWN_DAYS,
                      date: lockDateLabel,
                      old: currentUsername,
                      defaultValue:
                        'Your username will be locked for {{days}} days (until {{date}}). Your old username @{{old}} will never be given to anyone else.',
                    })
                  : t('profile.usernameConfirmLockFirst', {
                      days: USERNAME_CHANGE_COOLDOWN_DAYS,
                      date: lockDateLabel,
                      defaultValue:
                        'Your username will be locked for {{days}} days (until {{date}}). Your old username will never be given to anyone else.',
                    })
              })()}
            </span>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={() => setPendingUsername(null)}
              data-testid="username-confirm-cancel"
              className="min-h-[44px] w-full sm:w-auto"
            >
              {t('profile.usernameConfirmBack', 'Go back')}
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={isSaving}
              onClick={() => void handleConfirmClaim()}
              data-testid="username-confirm-submit"
              className="min-h-[44px] w-full sm:w-auto"
            >
              {t('profile.usernameConfirmSubmit', 'Change username')}
            </Button>
          </div>
        </div>
      </Modal>

      <UsernameLookupDialog
        isOpen={isLookupOpen}
        onClose={() => setIsLookupOpen(false)}
      />
    </div>
  )
}
