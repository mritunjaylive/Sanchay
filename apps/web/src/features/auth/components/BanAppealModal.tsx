import React, { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { submitBanAppeal } from '../../admin/lib/adminApi'
import { BottomSheet, Button, Input, SheetFooterActions } from '../../../ui'

interface BanAppealModalProps {
  initialEmail?: string
  isOpen?: boolean
  onClose: () => void
}

export function BanAppealModal({ initialEmail = '', isOpen = true, onClose }: BanAppealModalProps) {
  const { t } = useTranslation()
  const formId = useId()
  const [email, setEmail] = useState(initialEmail)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)

    try {
      const res = await submitBanAppeal(email, message)
      setSuccess(res.message)
      setMessage('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit appeal')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('auth.appealAccountBan', 'Appeal Account Ban')}
      size="sm"
      footer={
        success ? (
          <Button type="button" variant="primary" className="w-full h-11" onClick={onClose}>
            {t('common.close', 'Close')}
          </Button>
        ) : (
          <SheetFooterActions>
            <Button
              type="button"
              variant="outline"
              className="flex-1 sm:flex-none h-11"
              onClick={onClose}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              className="flex-1 sm:flex-none h-11"
              isLoading={submitting}
            >
              {submitting ? 'Submitting...' : 'Submit Appeal'}
            </Button>
          </SheetFooterActions>
        )
      }
    >
      {success ? (
        <div className="rounded-xl border border-income/30 bg-income/10 p-4 text-sm text-income">
          {success}
        </div>
      ) : (
        <form id={formId} onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <p className="text-sm text-text-muted">
            If you believe your account was banned by mistake, explain below and an admin will
            review it.
          </p>

          {error && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
              {error}
            </div>
          )}

          <Input
            id="ban-appeal-email"
            label="Account Email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />

          <div className="space-y-1">
            <label htmlFor="ban-appeal-reason" className="text-xs font-medium text-text-muted block">
              Reason for Appeal
            </label>
            <textarea
              id="ban-appeal-reason"
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Explain why your account should be unbanned..."
              className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-base sm:text-sm text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </form>
      )}
    </BottomSheet>
  )
}
