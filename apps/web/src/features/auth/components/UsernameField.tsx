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
import { AtSign, Check, AlertCircle, Search, WifiOff, Clock } from 'lucide-react'
import {
  getNextUsernameEligibleAt,
  isUsernameChangeEligible,
  normalizeUsernameInput,
  validateUsernameFormat,
  type UsernameFormatError,
} from '@sanchay/shared'
import { Button, Input } from '../../../ui'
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

  const handleClaim = async () => {
    setErrorMsg(null)
    setSuccessMsg(null)

    const check = validateUsernameFormat(input)
    if (!check.ok) {
      setErrorMsg(formatErrorMessage(t, check.reason))
      return
    }

    setIsSaving(true)
    try {
      const res = await claimOrChangeUsername(check.value)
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
          onClick={() => void handleClaim()}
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

      <UsernameLookupDialog
        isOpen={isLookupOpen}
        onClose={() => setIsLookupOpen(false)}
      />
    </div>
  )
}
