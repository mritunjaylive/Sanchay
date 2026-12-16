import type { LocalNotificationSchema } from '@capacitor/local-notifications'
import { db } from '../../../db/db'
import { todayLocal } from '../../../domain/dates'
import { getCardStatementDates } from '../../../domain/creditCards'
import { occurrences } from '../../../domain/recurrence'
import { isNativeAndroid } from '../../../lib/platform'

export interface NativeReminderSettings {
  dailyReminderEnabled: boolean
  dailyReminderTime: string
  billAlertsEnabled: boolean
}

export interface ScheduleRemindersResult {
  scheduled: boolean
  permissionDenied: boolean
}

const DAILY_REMINDER_ID = 1001
const BILL_ALERT_BASE_ID = 2000
const MAX_UPCOMING_ALERTS = 20
const LOOKAHEAD_DAYS = 14

function parseTimeParts(timeStr: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim())
  if (!match) return { hour: 21, minute: 0 }
  const hour = Math.min(23, Math.max(0, Number(match[1])))
  const minute = Math.min(59, Math.max(0, Number(match[2])))
  return { hour, minute }
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1)
  dt.setDate(dt.getDate() + days)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function toLocalAlertDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1, 9, 0, 0, 0)
}

export async function computeUpcomingAlerts(
  todayStr = todayLocal(),
  now = new Date(),
): Promise<LocalNotificationSchema[]> {
  const horizonStr = addDays(todayStr, LOOKAHEAD_DAYS)

  const [accounts, rules, overrides, loanTerms, transactions] = await Promise.all([
    db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).toArray(),
    db.recurringRules.filter((r) => !r.deletedAt && !r.pausedAt).toArray(),
    db.recurringOverrides.filter((o) => !o.deletedAt).toArray(),
    db.loanTerms.filter((l) => !l.deletedAt).toArray(),
    db.transactions
      .where('occurredOn')
      .aboveOrEqual(todayStr)
      .filter((tx) => !tx.deletedAt)
      .toArray(),
  ])

  const candidates: Array<{ title: string; body: string; at: Date }> = []

  // 1. Credit card & PayLater due dates
  for (const acc of accounts) {
    if (acc.kind !== 'credit_card' && acc.kind !== 'pay_later') continue
    const dates = getCardStatementDates(acc, todayStr)
    if (!dates) continue
    const due = dates.paymentDueDate
    if (due >= todayStr && due <= horizonStr) {
      const fireAt = toLocalAlertDate(due)
      if (fireAt > now) {
        candidates.push({
          title: `${acc.name} due`,
          body: `Card payment due on ${due}. Tap to review in Sanchay.`,
          at: fireAt,
        })
      }
    }
  }

  // 2. Upcoming recurring bills
  for (const rule of rules) {
    const ruleOverrides = overrides.filter((o) => o.ruleId === rule.id)
    const dueDates = occurrences(rule, todayStr, horizonStr, ruleOverrides)
    for (const d of dueDates) {
      const alreadyPaid = transactions.some(
        (tx) => tx.recurringRuleId === rule.id && tx.recurringOccurrenceDate === d,
      )
      if (alreadyPaid) continue
      const fireAt = toLocalAlertDate(d)
      if (fireAt > now) {
        candidates.push({
          title: `Upcoming bill: ${rule.title}`,
          body: `Scheduled for ${d}. Open Sanchay to log or confirm.`,
          at: fireAt,
        })
      }
    }
  }

  // 3. Loan EMI payment days
  const activeAccountMap = new Map(accounts.map((a) => [a.id, a]))
  for (const loan of loanTerms) {
    if (loan.direction !== 'borrowed' || !loan.paymentDay) continue
    const loanAcc = activeAccountMap.get(loan.accountId)
    if (!loanAcc) continue

    const [yStr, mStr] = todayStr.split('-')
    const y = Number(yStr)
    const m = Number(mStr)
    for (let monthOffset = 0; monthOffset <= 1; monthOffset++) {
      const dt = new Date(y, m - 1 + monthOffset, 1)
      const daysInMon = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate()
      const day = Math.min(loan.paymentDay, daysInMon)
      const emiDateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (emiDateStr >= todayStr && emiDateStr <= horizonStr) {
        const fireAt = toLocalAlertDate(emiDateStr)
        if (fireAt > now) {
          candidates.push({
            title: `Loan EMI due: ${loanAcc.name}`,
            body: `EMI payment scheduled on ${emiDateStr}.`,
            at: fireAt,
          })
        }
      }
    }
  }

  candidates.sort((a, b) => a.at.getTime() - b.at.getTime())

  return candidates.slice(0, MAX_UPCOMING_ALERTS).map((item, idx) => ({
    id: BILL_ALERT_BASE_ID + idx,
    title: item.title,
    body: item.body,
    schedule: { at: item.at, allowWhileIdle: true },
    isExactNotification: false,
    autoCancel: true,
  }))
}

export async function cancelAllReminders(): Promise<void> {
  if (!isNativeAndroid()) return
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const pending = await LocalNotifications.getPending()
  if (pending.notifications.length > 0) {
    await LocalNotifications.cancel({ notifications: pending.notifications })
  }
}

export async function scheduleReminders(
  settings: NativeReminderSettings,
): Promise<ScheduleRemindersResult> {
  if (!isNativeAndroid()) {
    return { scheduled: false, permissionDenied: false }
  }

  if (!settings.dailyReminderEnabled && !settings.billAlertsEnabled) {
    await cancelAllReminders()
    return { scheduled: false, permissionDenied: false }
  }

  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const currentPerm = await LocalNotifications.checkPermissions()
  const finalPerm =
    currentPerm.display === 'granted'
      ? currentPerm
      : await LocalNotifications.requestPermissions()

  if (finalPerm.display !== 'granted') {
    return {
      scheduled: false,
      permissionDenied: finalPerm.display === 'denied',
    }
  }

  await cancelAllReminders()

  const notifications: LocalNotificationSchema[] = []

  if (settings.dailyReminderEnabled) {
    const { hour, minute } = parseTimeParts(settings.dailyReminderTime)
    notifications.push({
      id: DAILY_REMINDER_ID,
      title: 'Sanchay Daily Reminder',
      body: "Don't forget to log today's expenses in Sanchay.",
      schedule: {
        on: { hour, minute },
        repeats: true,
        allowWhileIdle: true,
      },
      isExactNotification: false,
      autoCancel: true,
    })
  }

  if (settings.billAlertsEnabled) {
    const upcoming = await computeUpcomingAlerts()
    notifications.push(...upcoming)
  }

  if (notifications.length > 0) {
    await LocalNotifications.schedule({ notifications })
  }

  return { scheduled: notifications.length > 0, permissionDenied: false }
}
