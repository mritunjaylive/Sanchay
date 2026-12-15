import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import {
  cancelAllReminders,
  computeUpcomingAlerts,
  scheduleReminders,
} from '../services/nativeNotifications'

const mockCheckPermissions = vi.fn()
const mockRequestPermissions = vi.fn()
const mockGetPending = vi.fn()
const mockCancel = vi.fn()
const mockSchedule = vi.fn()

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: (...args: unknown[]) => mockCheckPermissions(...args),
    requestPermissions: (...args: unknown[]) => mockRequestPermissions(...args),
    getPending: (...args: unknown[]) => mockGetPending(...args),
    cancel: (...args: unknown[]) => mockCancel(...args),
    schedule: (...args: unknown[]) => mockSchedule(...args),
  },
}))

describe('nativeNotifications.ts', () => {
  const originalCapacitor = (window as Window & { Capacitor?: unknown }).Capacitor

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetPending.mockResolvedValue({ notifications: [] })
    mockCancel.mockResolvedValue(undefined)
    mockSchedule.mockResolvedValue({ notifications: [{ id: 1001 }] })
  })

  afterEach(() => {
    if (originalCapacitor === undefined) {
      delete (window as Window & { Capacitor?: unknown }).Capacitor
    } else {
      ;(window as Window & { Capacitor?: unknown }).Capacitor = originalCapacitor
    }
  })

  it('does NOT call LocalNotifications when isNativeAndroid() is false', async () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor

    const result = await scheduleReminders({
      dailyReminderEnabled: true,
      dailyReminderTime: '21:00',
      billAlertsEnabled: true,
    })

    expect(result).toEqual({ scheduled: false, permissionDenied: false })
    expect(mockCheckPermissions).not.toHaveBeenCalled()
    expect(mockRequestPermissions).not.toHaveBeenCalled()
    expect(mockSchedule).not.toHaveBeenCalled()

    await cancelAllReminders()
    expect(mockGetPending).not.toHaveBeenCalled()
  })

  it('schedules daily reminder when enabled on native Android and permission is granted', async () => {
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    mockCheckPermissions.mockResolvedValue({ display: 'prompt' })
    mockRequestPermissions.mockResolvedValue({ display: 'granted' })
    mockGetPending.mockResolvedValue({ notifications: [{ id: 1001 }] })

    const result = await scheduleReminders({
      dailyReminderEnabled: true,
      dailyReminderTime: '20:30',
      billAlertsEnabled: false,
    })

    expect(result).toEqual({ scheduled: true, permissionDenied: false })
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1)
    expect(mockCancel).toHaveBeenCalledWith({ notifications: [{ id: 1001 }] })
    expect(mockSchedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({
          id: 1001,
          schedule: {
            on: { hour: 20, minute: 30 },
            repeats: true,
            allowWhileIdle: true,
          },
          isExactNotification: false,
        }),
      ],
    })
  })

  it('reports permissionDenied and does NOT schedule when Android permission is denied', async () => {
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    mockCheckPermissions.mockResolvedValue({ display: 'prompt' })
    mockRequestPermissions.mockResolvedValue({ display: 'denied' })

    const result = await scheduleReminders({
      dailyReminderEnabled: true,
      dailyReminderTime: '21:00',
      billAlertsEnabled: false,
    })

    expect(result).toEqual({ scheduled: false, permissionDenied: true })
    expect(mockSchedule).not.toHaveBeenCalled()
  })

  it('does NOT request permission when all reminder toggles are disabled', async () => {
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }

    const result = await scheduleReminders({
      dailyReminderEnabled: false,
      dailyReminderTime: '21:00',
      billAlertsEnabled: false,
    })

    expect(result).toEqual({ scheduled: false, permissionDenied: false })
    expect(mockCheckPermissions).not.toHaveBeenCalled()
    expect(mockRequestPermissions).not.toHaveBeenCalled()
    expect(mockSchedule).not.toHaveBeenCalled()
  })

  it('computeUpcomingAlerts queries future transactions via occurredOn index without full-table scan', async () => {
    const whereSpy = vi.spyOn(db.transactions, 'where')
    const alerts = await computeUpcomingAlerts('2026-12-16', new Date('2026-12-16T08:00:00'))
    expect(Array.isArray(alerts)).toBe(true)
    expect(whereSpy).toHaveBeenCalledWith('occurredOn')
    whereSpy.mockRestore()
  })
})
