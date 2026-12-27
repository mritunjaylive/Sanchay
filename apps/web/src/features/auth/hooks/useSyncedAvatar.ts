/**
 * features/auth/hooks/useSyncedAvatar.ts — Lightweight hook for displaying the
 * synced/cached profile picture without pulling avatarService into the startup bundle.
 */

import { useEffect, useState } from 'react'
import { useAuthStore } from '../stores/authStore'

const LOCAL_AVATAR_PREFIX = 'sanchay_user_avatar_'
const PENDING_DELETE_PREFIX = 'sanchay_avatar_pending_delete_'

function readImmediateLocalAvatar(userId: string | undefined): string | null {
  if (!userId || typeof localStorage === 'undefined') return null
  try {
    return localStorage.getItem(`${LOCAL_AVATAR_PREFIX}${userId}`)
  } catch {
    return null
  }
}

function readSafeMetadataAvatar(user: { user_metadata?: Record<string, unknown> } | undefined): string | null {
  const raw = user?.user_metadata?.['avatar_url']
  if (typeof raw === 'string' && raw.length > 0 && raw.length <= 512 && !raw.startsWith('data:')) {
    return raw
  }
  return null
}

function hasPendingDelete(userId: string | undefined): boolean {
  if (!userId || typeof localStorage === 'undefined') return false
  try {
    return Boolean(localStorage.getItem(`${PENDING_DELETE_PREFIX}${userId}`))
  } catch {
    return false
  }
}

export function useSyncedAvatar(): string | null {
  const user = useAuthStore((s) => s.session?.user)
  const profile = useAuthStore((s) => s.profile)
  const profileSyncedUserId = useAuthStore((s) => s.profileSyncedUserId)

  const userId = user?.id
  const avatarPath = profile?.avatarPath
  const avatarUpdatedAt = profile?.avatarUpdatedAt
  const profileSyncedFromServer = Boolean(userId && profileSyncedUserId === userId)

  // Track owner userId alongside URL so switching accounts or signing out never
  // shows the previous account's avatar even for a single render frame.
  const [resolved, setResolved] = useState<{ userId: string | undefined; url: string | null }>(() => ({
    userId,
    url: hasPendingDelete(userId)
      ? null
      : (readImmediateLocalAvatar(userId) ?? readSafeMetadataAvatar(user)),
  }))
  const [refreshTick, setRefreshTick] = useState(0)

  // Listen to explicit avatar updates from EditProfileModal / clearAvatarCache
  useEffect(() => {
    if (!userId) {
      setResolved({ userId: undefined, url: null })
      return
    }
    let active = true
    let unsubscribe: (() => void) | undefined

    const immediate = hasPendingDelete(userId)
      ? null
      : (readImmediateLocalAvatar(userId) ?? readSafeMetadataAvatar(user))
    setResolved((prev) => (prev.userId === userId ? prev : { userId, url: immediate }))

    const shouldLoadService = Boolean(
      avatarPath !== undefined ||
        readImmediateLocalAvatar(userId) ||
        hasPendingDelete(userId),
    )

    if (!shouldLoadService) {
      setResolved({ userId, url: readSafeMetadataAvatar(user) })
      return
    }

    import('../lib/avatarService')
      .then(async (svc) => {
        if (!active) return
        unsubscribe = svc.subscribeAvatarChanges((changedUserId) => {
          if (!changedUserId || changedUserId === userId) {
            setRefreshTick((t) => t + 1)
          }
        })
        const nextUrl = await svc.syncAvatarFromServer(userId, profile, {
          profileSyncedFromServer,
        })
        if (!active) return
        setResolved({ userId, url: nextUrl ?? readSafeMetadataAvatar(user) })
      })
      .catch(() => {
        if (active) {
          setResolved({
            userId,
            url: hasPendingDelete(userId)
              ? null
              : (readImmediateLocalAvatar(userId) ?? readSafeMetadataAvatar(user)),
          })
        }
      })

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [userId, avatarPath, avatarUpdatedAt, profileSyncedFromServer, refreshTick, profile, user])

  if (!userId || resolved.userId !== userId) {
    return hasPendingDelete(userId)
      ? null
      : (readImmediateLocalAvatar(userId) ?? readSafeMetadataAvatar(user))
  }
  return resolved.url
}
