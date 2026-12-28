/**
 * features/auth/components/UsernameLookupDialog.tsx
 *
 * Exact-match username lookup dialog launched from Edit Profile.
 * Calls `lookupUsername()` (Edge Function -> user-scoped `lookup_username` RPC).
 * Displays ONLY avatar, display name, and @username — never email or user ID.
 */

import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { AtSign, Search, AlertCircle, WifiOff } from 'lucide-react'
import { normalizeUsernameInput } from '@sanchay/shared'
import { Modal, Button, Input, Avatar } from '../../../ui'
import { lookupUsername, type LookupUsernameResult } from '../lib/usernameService'

export interface UsernameLookupDialogProps {
  isOpen: boolean
  onClose: () => void
}

export function UsernameLookupDialog({ isOpen, onClose }: UsernameLookupDialogProps) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [result, setResult] = useState<LookupUsernameResult | null>(null)

  useEffect(() => {
    if (isOpen) {
      setQuery('')
      setIsSearching(false)
      setResult(null)
    }
  }, [isOpen])

  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false
  const cleaned = normalizeUsernameInput(query)

  const handleSearch = async () => {
    if (!cleaned || !online) return
    setIsSearching(true)
    setResult(null)
    try {
      const res = await lookupUsername(cleaned)
      setResult(res)
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('profile.lookupTitle', 'Find a User')}
      description={t(
        'profile.lookupDesc',
        'Search by exact username. Only display name, username, and avatar are shown.',
      )}
      size="sm"
    >
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex-1 min-w-0">
            <Input
              aria-label={t('profile.usernameLabel', 'Username')}
              placeholder={t('profile.lookupPlaceholder', 'Exact @username')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setResult(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleSearch()
                }
              }}
              leftIcon={<AtSign size={15} />}
              disabled={!online || isSearching}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Search size={14} />}
            isLoading={isSearching}
            disabled={!online || !cleaned}
            onClick={() => void handleSearch()}
            data-testid="username-lookup-submit"
            className="min-h-[44px] sm:min-h-[40px] shrink-0 whitespace-nowrap"
          >
            {t('common.search', 'Search')}
          </Button>
        </div>

        {!online && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface/50 p-3 text-xs text-text-muted">
            <WifiOff size={14} className="shrink-0" aria-hidden="true" />
            <span>{t('profile.lookupOffline', 'Connect to the internet to look up a username.')}</span>
          </div>
        )}

        {result && result.ok && result.found && (
          <div
            data-testid="username-lookup-found"
            className="flex items-center gap-3 rounded-xl border border-border bg-surface-elevated p-3"
          >
            <Avatar
              src={result.avatarUrl}
              name={result.displayName || result.username}
              size="md"
              className="ring-1 ring-border shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-text truncate">
                {result.displayName || result.username}
              </p>
              <p className="text-xs font-medium text-primary truncate">@{result.username}</p>
            </div>
          </div>
        )}

        {result && result.ok && !result.found && (
          <div
            role="status"
            data-testid="username-lookup-not-found"
            className="rounded-xl border border-border bg-surface/50 p-3 text-xs text-text-muted"
          >
            {t('profile.lookupNotFound', 'No user found with that exact username.')}
          </div>
        )}

        {result && !result.ok && (
          <div
            role="alert"
            data-testid="username-lookup-error"
            className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
          >
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span>
              {result.error === 'rate_limited'
                ? t('profile.lookupRateLimited', 'Too many searches. Please try again in an hour.')
                : result.error === 'offline'
                  ? t('profile.lookupOffline', 'Connect to the internet to look up a username.')
                  : t('profile.lookupFailed', 'Could not look up username. Please try again.')}
            </span>
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px] sm:min-h-[36px]">
            {t('common.close', 'Close')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
