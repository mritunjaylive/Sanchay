/**
 * features/notifications/components/NotificationCenter.tsx — In-app notification center.
 *
 * Displays a bell icon with unread count badge and a rich dropdown list of notifications.
 *
 * @see Sanchay_spec.md section 12.10, F-078
 */

import React, { useState, useRef, useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bell, Clock, Calendar, AlertCircle, ShieldAlert, Trash2, X } from 'lucide-react'
import { notificationRepo } from '../../../db/repositories/notificationRepo'
import { Button, Badge, confirmDialog } from '../../../ui'
import type { Notification } from '@sanchay/shared'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  dismissBackupReminder,
  dismissReconcileReminder,
  useActiveReminders,
} from '../hooks/useActiveReminders'

export function NotificationCenter() {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const startScreen = useSettingsStore((s) => s.startScreen)
  const { showBackupBanner, overdueReconcileCount } = useActiveReminders()

  const notifications = useLiveQuery(
    () => notificationRepo.getAll(),
    [],
    [] as Notification[],
  )

  const unreadCount = notifications.filter((n) => !n.readAt).length
  const isOnHome =
    location.pathname === '/home' || (location.pathname === '/' && startScreen === 'home')
  const hasBellBackupReminder = showBackupBanner && !isOnHome
  const hasBellReconcileReminder = overdueReconcileCount > 0

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  const handleNotificationClick = async (notification: Notification) => {
    if (!notification.readAt) {
      await notificationRepo.markAsRead(notification.id)
    }
    setIsOpen(false)

    // Navigate to target url if present in notification payload
    const data = notification.payload as { url?: string } | null
    if (data?.url) {
      navigate(data.url)
    }
  }

  const handleMarkAllRead = async () => {
    await notificationRepo.markAllAsRead()
  }

  const handleDelete = async (e: React.MouseEvent, notification: Notification) => {
    e.stopPropagation()
    const confirmed = await confirmDialog({
      title: 'Delete Notification',
      message: `Delete notification "${notification.title}"?`,
      confirmLabel: 'Delete',
      variant: 'danger',
    })
    if (!confirmed) return
    await notificationRepo.delete(notification.id)
  }

  const getIcon = (kind: string) => {
    switch (kind) {
      case 'bill_reminder':
        return <Calendar size={16} className="text-primary" />
      case 'budget_alert':
        return <AlertCircle size={16} className="text-warning" />
      default:
        return <Clock size={16} className="text-text-muted" />
    }
  }

  return (
    <div className="relative" ref={menuRef}>
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-label={
          unreadCount > 0
            ? t('common.notificationsUnread', {
                count: unreadCount,
                defaultValue: 'In-app notifications ({{count}} unread)',
              })
            : hasBellBackupReminder
              ? `${t('common.notifications', 'In-app notifications')} (${t('reminders.backupOverdueTitle', 'Scheduled backup due')})`
              : t('common.notifications', 'In-app notifications')
        }
        className="relative w-8 h-8 sm:w-9 sm:h-9 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-text-muted hover:text-text hover:bg-surface-overlay transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
      >
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-white shadow-sm animate-pulse"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : hasBellBackupReminder || hasBellReconcileReminder ? (
          <span
            data-testid="notification-bell-dot"
            aria-hidden="true"
            className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full bg-warning ring-2 ring-surface-elevated"
          />
        ) : null}
      </button>

      {/* Dropdown Popover — bounded within mobile viewport, anchored right on sm+ */}
      {isOpen && (
        <div className="fixed inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top))] sm:inset-x-auto sm:top-full sm:absolute sm:right-0 sm:mt-2 sm:w-96 rounded-2xl bg-surface-elevated border border-border shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
          {/* Header */}
          <div className="flex items-center justify-between p-3.5 border-b border-border bg-surface/50">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-text">Notifications</span>
              {unreadCount > 0 && (
                <Badge variant="primary" size="sm">
                  {unreadCount} new
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs text-primary hover:underline font-medium px-2 py-1 rounded"
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close notifications"
                className="p-1 text-text-muted hover:text-text rounded-lg"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* List */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-border">
            {hasBellBackupReminder && (
              <div
                data-testid="notification-backup-row"
                className="p-3.5 flex items-center justify-between gap-2.5 bg-warning/10"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-surface shrink-0 border border-warning/30">
                    <ShieldAlert size={16} className="text-warning" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text truncate">
                      {t('reminders.backupOverdueTitle', 'Scheduled backup due')}
                    </p>
                    <p className="text-xs text-text-muted truncate">
                      {t('reminders.backupOverdueDesc', 'Save a local JSON or encrypted (.sanchay.enc) snapshot for extra peace of mind.')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setIsOpen(false)
                      navigate('/settings?tab=data')
                    }}
                    className="min-h-[34px] px-2.5 text-xs whitespace-nowrap"
                  >
                    {t('reminders.backUpShort', 'Back up')}
                  </Button>
                  <button
                    type="button"
                    onClick={() => void dismissBackupReminder()}
                    aria-label={t('common.dismiss', 'Dismiss reminder')}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center text-text-muted hover:text-text rounded-lg"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {hasBellReconcileReminder && (
              <div
                data-testid="notification-reconcile-row"
                className="p-3.5 flex items-center justify-between gap-2.5 bg-warning/10"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-surface shrink-0 border border-warning/30">
                    <Clock size={16} className="text-warning" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text truncate">
                      {t('reminders.reconcileOverdueTitle', {
                        count: overdueReconcileCount,
                        defaultValue: '{{count}} account(s) due for reconciliation',
                      })}
                    </p>
                    <p className="text-xs text-text-muted truncate">
                      {t(
                        'reminders.reconcileOverdueDesc',
                        'Review your account balances against bank statements.',
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setIsOpen(false)
                      navigate('/accounts')
                    }}
                    className="min-h-[34px] px-2.5 text-xs whitespace-nowrap"
                  >
                    {t('common.open', 'Open')}
                  </Button>
                  <button
                    type="button"
                    onClick={() => void dismissReconcileReminder()}
                    aria-label={t('common.dismiss', 'Dismiss reminder')}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center text-text-muted hover:text-text rounded-lg"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {notifications.length === 0 && !hasBellBackupReminder && !hasBellReconcileReminder ? (
              <div className="py-12 px-4 text-center">
                <div className="inline-flex p-3 rounded-full bg-surface-overlay text-text-muted mb-2">
                  <Bell size={24} />
                </div>
                <p className="text-sm font-medium text-text">No notifications</p>
                <p className="text-xs text-text-muted mt-1">
                  You're all caught up! Due bills and budget alerts will appear here.
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`group p-3.5 flex items-start gap-3 transition-colors hover:bg-surface-overlay/80 ${
                    !n.readAt ? 'bg-primary/5' : ''
                  }`}
                >
                  <div className="p-2 rounded-xl bg-surface shrink-0 mt-0.5 border border-border">
                    {getIcon(n.kind)}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleNotificationClick(n)}
                    className="flex-1 min-w-0 text-left focus:outline-none focus:ring-1 focus:ring-primary rounded"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <p className={`text-xs font-semibold truncate ${!n.readAt ? 'text-text' : 'text-text-muted'}`}>
                        {n.title}
                      </p>
                      {!n.readAt && (
                        <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                      )}
                    </div>

                    <p className="text-xs text-text-muted mt-0.5 line-clamp-2 leading-relaxed">
                      {n.body}
                    </p>

                    <div className="flex items-center justify-between mt-2 pt-1 text-xs text-text-subtle">
                      <span>{new Date(n.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => void handleDelete(e, n)}
                    className="opacity-0 group-hover:opacity-100 hover:text-danger p-1.5 rounded transition-opacity min-w-[32px] min-h-[32px] flex items-center justify-center text-text-muted shrink-0"
                    title="Delete notification"
                    aria-label="Delete notification"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
