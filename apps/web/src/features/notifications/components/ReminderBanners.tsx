import React from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bell, ShieldAlert, X } from 'lucide-react'
import { Button } from '../../../ui'
import {
  dismissBackupReminder,
  dismissEveningNudge,
  useActiveReminders,
} from '../hooks/useActiveReminders'

export interface ReminderBannersProps {
  /** Home renders the compact scheduled-backup banner; list screens defer backup alerts to the bell dot. */
  surface?: 'home' | 'list'
}

export function ReminderBanners({ surface = 'home' }: ReminderBannersProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { ready, showBackupBanner, showEveningNudge, todayStr } = useActiveReminders()

  const showBackupOnSurface = showBackupBanner && surface === 'home'

  if (!ready || (!showBackupOnSurface && !showEveningNudge)) return null

  return (
    <div className="space-y-2">
      {showBackupOnSurface && (
        <div
          role="status"
          data-testid="backup-reminder-banner"
          className="flex items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-1.5 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert size={15} className="text-warning shrink-0" aria-hidden="true" />
            <span className="font-medium text-text truncate">
              {t('reminders.backupOverdueTitle', 'Scheduled backup due')}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate('/settings?tab=data')}
              className="min-h-[34px] px-2.5 text-xs whitespace-nowrap"
            >
              {t('reminders.backUpShort', 'Back up')}
            </Button>
            <button
              type="button"
              onClick={() => void dismissBackupReminder()}
              aria-label={t('common.dismiss', 'Dismiss reminder')}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-text-muted hover:text-text rounded-md"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {showEveningNudge && (
        <div
          role="status"
          data-testid="evening-nudge-banner"
          className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/8 px-3 py-1.5 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bell size={15} className="text-primary shrink-0" aria-hidden="true" />
            <span className="font-medium text-text truncate">
              {t('reminders.logTodayTitle', "Log today's expenses")}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate('/transactions/new?type=expense')}
              className="min-h-[34px] px-2.5 text-xs whitespace-nowrap"
            >
              {t('transactions.addExpense', 'Add Expense')}
            </Button>
            <button
              type="button"
              onClick={() => void dismissEveningNudge(todayStr)}
              aria-label={t('common.dismiss', 'Dismiss reminder')}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-text-muted hover:text-text rounded-md"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
