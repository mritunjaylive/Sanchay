import { beforeEach, describe, expect, it, vi } from 'vitest'

const getSession = vi.fn()
const updateUser = vi.fn()
const getByUserId = vi.fn()
const update = vi.fn()

vi.mock('../../../lib/supabase', () => ({
  supabase: { auth: { getSession, updateUser } },
}))
vi.mock('../../../db/repositories/profileRepo', () => ({
  profileRepo: { getByUserId, update },
}))

import { pushService } from '../services/pushService'

describe('pushService.syncDailyReminderPreference', () => {
  beforeEach(() => {
    getSession.mockReset()
    updateUser.mockReset().mockResolvedValue({})
    getByUserId.mockReset()
    update.mockReset().mockResolvedValue({})
  })

  it('writes the reminder prefs into profile.notificationPrefs, merging existing keys', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    getByUserId.mockResolvedValue({ id: 'u1', notificationPrefs: { billReminders: true } })

    await pushService.syncDailyReminderPreference(true, '21:30')

    expect(update).toHaveBeenCalledTimes(1)
    const [userId, patch] = update.mock.calls[0]!
    expect(userId).toBe('u1')
    expect(patch.notificationPrefs).toMatchObject({
      billReminders: true,
      daily_reminder_enabled: true,
      daily_reminder_time: '21:30',
      daily_reminder_tz_offset_min: -new Date().getTimezoneOffset(),
    })
  })

  it('still keeps the legacy auth-metadata copy for older push-dispatch deployments', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    getByUserId.mockResolvedValue({ id: 'u1', notificationPrefs: null })

    await pushService.syncDailyReminderPreference(false, '08:00')

    expect(updateUser).toHaveBeenCalledWith({
      data: expect.objectContaining({ daily_reminder_enabled: false, daily_reminder_time: '08:00' }),
    })
    expect(update.mock.calls[0]![1].notificationPrefs).toMatchObject({ daily_reminder_enabled: false })
  })

  it('does nothing when signed out', async () => {
    getSession.mockResolvedValue({ data: { session: null } })

    await pushService.syncDailyReminderPreference(true, '21:00')

    expect(update).not.toHaveBeenCalled()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('does not create a profile as a side effect when none exists locally', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    getByUserId.mockResolvedValue(undefined)

    await pushService.syncDailyReminderPreference(true, '21:00')

    expect(update).not.toHaveBeenCalled()
  })

  it('swallows profile write failures and still attempts the metadata write', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    getByUserId.mockRejectedValue(new Error('idb closed'))

    await expect(pushService.syncDailyReminderPreference(true, '21:00')).resolves.toBeUndefined()
    expect(updateUser).toHaveBeenCalledTimes(1)
  })
})
