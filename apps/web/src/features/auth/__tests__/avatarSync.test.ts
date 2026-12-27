import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { Profile } from '@sanchay/shared'
import { db } from '../../../db/db'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { collectFullBackupPayload, restoreBackupPayload } from '../../../lib/backup'
import { useAuthStore } from '../stores/authStore'
import { useSyncedAvatar } from '../hooks/useSyncedAvatar'
import {
  AVATAR_CACHE_NAME,
  buildAvatarCacheKey,
  clearAvatarCache,
  flushPendingAvatarDeletes,
  getLocalAvatarKey,
  getPendingDeleteKey,
  getPendingUploadKey,
  hasPendingAvatarDelete,
  hasPendingAvatarUpload,
  processAvatarImage,
  removeAvatarLocallyAndQueue,
  savePendingOfflineAvatar,
  syncAvatarFromServer,
} from '../lib/avatarService'

// In-memory Storage bucket & Cache Storage doubles for deterministic tests
const uploadSpy = vi.fn()
const downloadSpy = vi.fn()
const removeSpy = vi.fn()

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      signOut: vi.fn().mockResolvedValue({ error: null }),
      updateUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    storage: {
      from: () => ({
        upload: uploadSpy,
        download: downloadSpy,
        remove: removeSpy,
      }),
    },
  },
}))

function createMockCacheStorage() {
  const store = new Map<string, Map<string, Response>>()
  const ensure = (name: string) => {
    let bucket = store.get(name)
    if (!bucket) {
      bucket = new Map()
      store.set(name, bucket)
    }
    return bucket
  }
  return {
    _store: store,
    open: vi.fn(async (name: string) => {
      const bucket = ensure(name)
      return {
        match: vi.fn(async (req: string | Request) => {
          const url = typeof req === 'string' ? req : req.url
          return bucket.get(url)?.clone()
        }),
        put: vi.fn(async (req: string | Request, res: Response) => {
          const url = typeof req === 'string' ? req : req.url
          bucket.set(url, res.clone())
        }),
        delete: vi.fn(async (req: string | Request) => {
          const url = typeof req === 'string' ? req : req.url
          return bucket.delete(url)
        }),
        keys: vi.fn(async () => Array.from(bucket.keys()).map((url) => ({ url } as Request))),
      }
    }),
    delete: vi.fn(async (name: string) => store.delete(name)),
  }
}

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222'
const DATA_URL_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DATA_URL_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  const now = '2026-12-28T10:00:00.000Z'
  return {
    id: USER_ID,
    userId: USER_ID,
    displayName: 'Alice',
    baseCurrency: 'INR',
    locale: 'en-IN',
    timeZone: 'Asia/Kolkata',
    theme: 'system',
    accent: 'emerald',
    defaultAccountId: null,
    hideBalances: false,
    weekStart: 1,
    monthStartDay: 1,
    onboardedAt: now,
    notificationPrefs: {},
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
    ...overrides,
  }
}

describe('Avatar sync, migration gating, offline queue, and cache cleanup', () => {
  let mockCaches: ReturnType<typeof createMockCacheStorage>
  let originalCaches: unknown
  let originalCreateObjectURL: unknown
  let originalRevokeObjectURL: unknown
  let originalOnLine: PropertyDescriptor | undefined
  let originalFetch: typeof globalThis.fetch
  let originalImage: typeof globalThis.Image
  let originalGetContext: typeof HTMLCanvasElement.prototype.getContext
  let originalToBlob: typeof HTMLCanvasElement.prototype.toBlob
  let urlCounter = 0

  beforeEach(async () => {
    vi.clearAllMocks()
    localStorage.clear()
    await db.wipeAll()

    mockCaches = createMockCacheStorage()
    originalCaches = (globalThis as { caches?: unknown }).caches
    Object.defineProperty(globalThis, 'caches', {
      value: mockCaches,
      configurable: true,
      writable: true,
    })

    urlCounter = 0
    originalCreateObjectURL = URL.createObjectURL
    originalRevokeObjectURL = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => `blob:mock-${++urlCounter}`)
    URL.revokeObjectURL = vi.fn()

    originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine')
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    })

    originalFetch = globalThis.fetch
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const s = String(input)
      if (s.startsWith('data:')) {
        const [meta, b64] = s.split(',')
        const mime = meta?.match(/data:([^;]+)/)?.[1] ?? 'image/png'
        const bin = Uint8Array.from(atob(b64 ?? ''), (c) => c.charCodeAt(0))
        return new Response(bin, { headers: { 'Content-Type': mime } })
      }
      throw new Error(`Unexpected fetch in avatarSync test: ${s}`)
    }) as typeof globalThis.fetch

    // Stub Image + Canvas for deterministic 256x256 resize/crop tests
    originalImage = globalThis.Image
    globalThis.Image = class MockImage {
      naturalWidth = 600
      naturalHeight = 400
      width = 600
      height = 400
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_val: string) {
        queueMicrotask(() => this.onload?.())
      }
    } as unknown as typeof Image

    originalGetContext = HTMLCanvasElement.prototype.getContext
    originalToBlob = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = vi.fn(function (
      cb: BlobCallback,
      type?: string,
    ) {
      const actualType = type || 'image/webp'
      cb(new Blob([new Uint8Array(64)], { type: actualType }))
    }) as unknown as typeof HTMLCanvasElement.prototype.toBlob

    uploadSpy.mockReset()
    downloadSpy.mockReset()
    removeSpy.mockReset()
    uploadSpy.mockResolvedValue({ error: null })
    downloadSpy.mockResolvedValue({
      data: new Blob([new Uint8Array(64)], { type: 'image/webp' }),
      error: null,
    })
    removeSpy.mockResolvedValue({ error: null })

    useAuthStore.setState({
      session: null,
      profile: null,
      profileSyncedUserId: null,
      hydrationStatus: 'ready',
    })
  })

  afterEach(async () => {
    await clearAvatarCache(undefined, { preservePending: false })
    Object.defineProperty(globalThis, 'caches', {
      value: originalCaches,
      configurable: true,
      writable: true,
    })
    URL.createObjectURL = originalCreateObjectURL as typeof URL.createObjectURL
    URL.revokeObjectURL = originalRevokeObjectURL as typeof URL.revokeObjectURL
    if (originalOnLine) {
      Object.defineProperty(navigator, 'onLine', originalOnLine)
    }
    globalThis.fetch = originalFetch
    globalThis.Image = originalImage
    HTMLCanvasElement.prototype.getContext = originalGetContext
    HTMLCanvasElement.prototype.toBlob = originalToBlob
  })

  it('resizes & center-crops to 256x256 WebP and falls back to JPEG when WebP unsupported', async () => {
    const input = new Blob([new Uint8Array(128)], { type: 'image/png' })
    const webp = await processAvatarImage(input)
    expect(webp.width).toBe(256)
    expect(webp.height).toBe(256)
    expect(webp.contentType).toBe('image/webp')
    expect(webp.ext).toBe('webp')

    // Simulate WebView that returns image/png when asked for image/webp
    HTMLCanvasElement.prototype.toBlob = vi.fn(function (cb: BlobCallback, type?: string) {
      const resolvedType = type === 'image/webp' ? 'image/png' : (type ?? 'image/jpeg')
      cb(new Blob([new Uint8Array(64)], { type: resolvedType }))
    }) as unknown as typeof HTMLCanvasElement.prototype.toBlob

    const jpeg = await processAvatarImage(input)
    expect(jpeg.contentType).toBe('image/jpeg')
    expect(jpeg.ext).toBe('jpg')
  })

  it('two devices with different old pictures: never overwrites server photo before or after profile pull', async () => {
    // Device B boots with an old local picture B and NO profile sync yet
    localStorage.setItem(getLocalAvatarKey(USER_ID), DATA_URL_B)
    const unsyncedProfile = makeProfile({ avatarPath: undefined, avatarUpdatedAt: undefined })
    await db.profiles.put(unsyncedProfile)

    // Before profiles pull completes, Device B MUST NOT upload its local photo B
    const beforeSync = await syncAvatarFromServer(USER_ID, unsyncedProfile, {
      profileSyncedFromServer: false,
    })
    expect(beforeSync).toBe(DATA_URL_B)
    expect(uploadSpy).not.toHaveBeenCalled()
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBe(DATA_URL_B)

    // Now server pull finishes and reveals Device A's avatar is already on the server
    const serverProfile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-28T10:05:00.000Z',
    })
    await db.profiles.put(serverProfile)

    const afterSync = await syncAvatarFromServer(USER_ID, serverProfile, {
      profileSyncedFromServer: true,
    })
    expect(uploadSpy).not.toHaveBeenCalled()
    expect(downloadSpy).toHaveBeenCalledWith(`${USER_ID}/avatar.webp`)
    expect(afterSync).toMatch(/^blob:mock-/)
    // Stale legacy local photo B is cleared only after server download succeeded
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBeNull()

    // Second call with identical avatarUpdatedAt hits Cache Storage without re-downloading
    downloadSpy.mockClear()
    const cachedHit = await syncAvatarFromServer(USER_ID, serverProfile, {
      profileSyncedFromServer: true,
    })
    expect(cachedHit).toBe(afterSync)
    expect(downloadSpy).not.toHaveBeenCalled()
  })

  it('migrates legacy local picture only after server profile sync confirms no server avatar, keeping local copy on failure', async () => {
    localStorage.setItem(getLocalAvatarKey(USER_ID), DATA_URL_A)
    const profile = makeProfile({ avatarPath: null, avatarUpdatedAt: null })
    await db.profiles.put(profile)

    // Simulate transient upload failure — local copy must survive!
    uploadSpy.mockResolvedValueOnce({ error: new Error('network down') })
    const failedResult = await syncAvatarFromServer(USER_ID, profile, {
      profileSyncedFromServer: true,
    })
    expect(failedResult).toBe(DATA_URL_A)
    expect(uploadSpy).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBe(DATA_URL_A)

    // Now upload succeeds — profile gets avatarPath and local copy is removed
    uploadSpy.mockResolvedValueOnce({ error: null })
    const okResult = await syncAvatarFromServer(USER_ID, profile, {
      profileSyncedFromServer: true,
    })
    expect(okResult).toMatch(/^blob:mock-/)
    expect(uploadSpy).toHaveBeenCalledTimes(2)
    const saved = await profileRepo.getByUserId(USER_ID)
    expect(saved?.avatarPath).toBe(`${USER_ID}/avatar.webp`)
    expect(saved?.avatarUpdatedAt).toBeTruthy()
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBeNull()
  })

  it('remove-while-offline sets avatarPath to null, queues remote deletion, and flushes once online without resurrecting', async () => {
    const profile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-28T10:00:00.000Z',
    })
    await db.profiles.put(profile)

    // Prime cache while online
    await syncAvatarFromServer(USER_ID, profile, { profileSyncedFromServer: true })
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size).toBe(1)

    // Go offline and remove avatar
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const removed = await removeAvatarLocallyAndQueue(USER_ID, profile.avatarPath)
    expect(removed.queued).toBe(true)
    expect(hasPendingAvatarDelete(USER_ID)).toBe(true)
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size ?? 0).toBe(0)
    expect(removeSpy).not.toHaveBeenCalled()

    await profileRepo.update(USER_ID, {
      avatarPath: null,
      avatarUpdatedAt: removed.updatedAt,
    })

    // Come back online and sync — queued delete flushes and avatar stays null
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const flushed = await flushPendingAvatarDeletes(USER_ID)
    expect(flushed).toBe(true)
    expect(removeSpy).toHaveBeenCalledTimes(1)
    expect(removeSpy.mock.calls[0]?.[0]).toContain(`${USER_ID}/avatar.webp`)
    expect(localStorage.getItem(getPendingDeleteKey(USER_ID))).toBeNull()

    const after = await profileRepo.getByUserId(USER_ID)
    expect(after?.avatarPath).toBeNull()
    const resolved = await syncAvatarFromServer(USER_ID, after, {
      profileSyncedFromServer: true,
    })
    expect(resolved).toBeNull()
  })

  it('clears synced Cache Storage on sign-out and account switch while preserving un-uploaded local pictures and pending changes', async () => {
    const profile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-28T10:00:00.000Z',
    })
    await db.profiles.put(profile)
    localStorage.setItem('sanchay_last_user_id', USER_ID)

    await syncAvatarFromServer(USER_ID, profile, { profileSyncedFromServer: true })
    const cacheKey = buildAvatarCacheKey(USER_ID, profile.avatarUpdatedAt!)
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.has(cacheKey)).toBe(true)

    // Store an un-uploaded local picture + pending upload marker keyed to USER_ID
    localStorage.setItem(getLocalAvatarKey(USER_ID), DATA_URL_A)
    localStorage.setItem(
      getPendingUploadKey(USER_ID),
      JSON.stringify({ contentType: 'image/webp', ext: 'webp', updatedAt: '2026-12-28T10:05:00.000Z' }),
    )

    // 1. Account switch clears synced cache and resets profileSyncedUserId,
    //    but keeps USER_ID's pending upload keyed to USER_ID.
    useAuthStore.setState({ profileSyncedUserId: USER_ID })
    const switchResult = await useAuthStore.getState().ensureLocalUser(OTHER_USER_ID)
    expect(switchResult).toBe('switched')
    expect(useAuthStore.getState().profileSyncedUserId).toBeNull()
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size ?? 0).toBe(0)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBe(DATA_URL_A)
    expect(hasPendingAvatarUpload(USER_ID)).toBe(true)

    // 2. Sign-out clears synced cache and resets profileSyncedUserId,
    //    but keeps USER_ID's pending upload keyed to USER_ID.
    await db.profiles.put(profile)
    await syncAvatarFromServer(USER_ID, profile, { profileSyncedFromServer: true })
    // Re-seed pending upload (previous online syncAvatarFromServer skipped while offline)
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    savePendingOfflineAvatar(USER_ID, {
      blob: new Blob([new Uint8Array(64)], { type: 'image/webp' }),
      contentType: 'image/webp',
      ext: 'webp',
      dataUrl: DATA_URL_A,
      width: 256,
      height: 256,
    })
    useAuthStore.setState({
      session: { user: { id: USER_ID } } as never,
      profile,
      profileSyncedUserId: USER_ID,
    })
    const signOutRes = await useAuthStore.getState().signOut({ discardUnsynced: true })
    expect(signOutRes.ok).toBe(true)
    expect(useAuthStore.getState().profileSyncedUserId).toBeNull()
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size ?? 0).toBe(0)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBe(DATA_URL_A)
    expect(hasPendingAvatarUpload(USER_ID)).toBe(true)
  })

  it('never shows User A pending picture to User B across account switch, and uploads it when User A signs in again', async () => {
    // User A picks a new avatar while offline
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    savePendingOfflineAvatar(USER_ID, {
      blob: new Blob([new Uint8Array(64)], { type: 'image/webp' }),
      contentType: 'image/webp',
      ext: 'webp',
      dataUrl: DATA_URL_A,
      width: 256,
      height: 256,
    })
    const profileA = makeProfile({ avatarPath: null, avatarUpdatedAt: null })
    await db.profiles.put(profileA)
    useAuthStore.setState({
      session: { user: { id: USER_ID, user_metadata: {} } } as never,
      profile: profileA,
      profileSyncedUserId: null,
    })

    // User A sees their pending offline picture immediately
    const { result, rerender, unmount } = renderHook(() => useSyncedAvatar())
    expect(result.current).toBe(DATA_URL_A)

    // Switch to User B (online): User A's pending picture must stay in localStorage
    // and must NEVER be shown to User B
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    await act(async () => {
      const switchResult = await useAuthStore.getState().ensureLocalUser(OTHER_USER_ID)
      expect(switchResult).toBe('switched')
    })

    const profileB = makeProfile({
      id: OTHER_USER_ID,
      userId: OTHER_USER_ID,
      displayName: 'Bob',
      avatarPath: null,
      avatarUpdatedAt: null,
    })
    await db.profiles.put(profileB)
    await act(async () => {
      useAuthStore.setState({
        session: { user: { id: OTHER_USER_ID, user_metadata: {} } } as never,
        profile: profileB,
        profileSyncedUserId: OTHER_USER_ID,
      })
      rerender()
    })

    expect(result.current).toBeNull()
    expect(uploadSpy).not.toHaveBeenCalled()
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBe(DATA_URL_A)
    expect(hasPendingAvatarUpload(USER_ID)).toBe(true)

    // Unmount User B's hook before completing User A's sign-in flow
    unmount()

    // User B signs out and User A signs back in online
    await useAuthStore.getState().signOut({ discardUnsynced: true })
    await db.profiles.put(profileA)

    // Transient failure during upload must NOT delete User A's pending photo
    uploadSpy.mockResolvedValueOnce({ error: new Error('temporary failure') })
    const retryLater = await syncAvatarFromServer(USER_ID, profileA, {
      profileSyncedFromServer: true,
    })
    expect(retryLater).toBe(DATA_URL_A)
    expect(uploadSpy).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBe(DATA_URL_A)
    expect(hasPendingAvatarUpload(USER_ID)).toBe(true)

    // Next sync succeeds: uploads User A's photo, updates profile, clears pending keys
    uploadSpy.mockResolvedValueOnce({ error: null })
    const uploadedUrl = await syncAvatarFromServer(USER_ID, profileA, {
      profileSyncedFromServer: true,
    })
    expect(uploadedUrl).toMatch(/^blob:mock-/)
    expect(uploadSpy).toHaveBeenCalledTimes(2)
    expect(uploadSpy.mock.calls[1]?.[0]).toBe(`${USER_ID}/avatar.webp`)
    const updatedA = await profileRepo.getByUserId(USER_ID)
    expect(updatedA?.avatarPath).toBe(`${USER_ID}/avatar.webp`)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBeNull()
    expect(hasPendingAvatarUpload(USER_ID)).toBe(false)
  })

  it('pending offline delete survives sign-out and switch, deletes on next sign-in, and yields to a newer server photo', async () => {
    const profile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-20T09:00:00.000Z',
    })
    await db.profiles.put(profile)

    // Go offline and remove avatar
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const removed = await removeAvatarLocallyAndQueue(USER_ID, profile.avatarPath)
    expect(removed.queued).toBe(true)
    expect(hasPendingAvatarDelete(USER_ID)).toBe(true)

    // Sign out with discardUnsynced and switch to User B
    useAuthStore.setState({
      session: { user: { id: USER_ID } } as never,
      profile,
      profileSyncedUserId: USER_ID,
    })
    await useAuthStore.getState().signOut({ discardUnsynced: true })
    expect(hasPendingAvatarDelete(USER_ID)).toBe(true)

    await useAuthStore.getState().ensureLocalUser(OTHER_USER_ID)
    expect(hasPendingAvatarDelete(USER_ID)).toBe(true)

    // User A signs back in online while server still has the OLD avatarPath
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    await db.profiles.put(profile)
    const afterDeleteSync = await syncAvatarFromServer(USER_ID, profile, {
      profileSyncedFromServer: true,
    })
    expect(afterDeleteSync).toBeNull()
    expect(removeSpy).toHaveBeenCalledTimes(1)
    expect(hasPendingAvatarDelete(USER_ID)).toBe(false)
    const cleared = await profileRepo.getByUserId(USER_ID)
    expect(cleared?.avatarPath).toBeNull()

    // If another device uploaded a NEWER photo after an offline delete, server wins
    removeSpy.mockClear()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    await removeAvatarLocallyAndQueue(USER_ID, `${USER_ID}/avatar.webp`)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })

    const newerServerProfile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2099-01-01T00:00:00.000Z',
    })
    await db.profiles.put(newerServerProfile)
    const keptUrl = await syncAvatarFromServer(USER_ID, newerServerProfile, {
      profileSyncedFromServer: true,
    })
    expect(keptUrl).toMatch(/^blob:mock-/)
    expect(removeSpy).not.toHaveBeenCalled()
    expect(hasPendingAvatarDelete(USER_ID)).toBe(false)
  })

  it('account deletion still removes cached avatars, local pictures, and all pending changes', async () => {
    const profile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-28T10:00:00.000Z',
    })
    await db.profiles.put(profile)
    await syncAvatarFromServer(USER_ID, profile, { profileSyncedFromServer: true })

    localStorage.setItem(getLocalAvatarKey(USER_ID), DATA_URL_A)
    localStorage.setItem(
      getPendingUploadKey(USER_ID),
      JSON.stringify({ contentType: 'image/webp', ext: 'webp', updatedAt: '2026-12-28T10:05:00.000Z' }),
    )
    localStorage.setItem(
      getPendingDeleteKey(OTHER_USER_ID),
      JSON.stringify({ paths: [`${OTHER_USER_ID}/avatar.webp`], updatedAt: '2026-12-28T10:05:00.000Z' }),
    )

    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as typeof globalThis.fetch
    useAuthStore.setState({
      session: { access_token: 'tok', user: { id: USER_ID } } as never,
      profile,
      profileSyncedUserId: USER_ID,
    })

    const res = await useAuthStore.getState().deleteAccount({ confirmation: 'DELETE' })
    expect(res.error).toBeNull()
    expect(useAuthStore.getState().profileSyncedUserId).toBeNull()
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size ?? 0).toBe(0)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBeNull()
    expect(localStorage.getItem(getPendingUploadKey(USER_ID))).toBeNull()
    expect(localStorage.getItem(getPendingDeleteKey(OTHER_USER_ID))).toBeNull()
  })

  it('preserves avatarPath and avatarUpdatedAt in backups without embedding image bytes', async () => {
    const profile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-28T10:00:00.000Z',
    })
    await db.profiles.put(profile)

    const payload = await collectFullBackupPayload()
    const exportedProfile = payload.profiles?.[0]
    expect(exportedProfile?.['avatarPath']).toBe(`${USER_ID}/avatar.webp`)
    expect(exportedProfile?.['avatarUpdatedAt']).toBe('2026-12-28T10:00:00.000Z')
    expect(JSON.stringify(exportedProfile)).not.toContain('data:image')

    await db.wipeAll()
    await restoreBackupPayload(payload)
    const restored = await profileRepo.getByUserId(USER_ID)
    expect(restored?.avatarPath).toBe(`${USER_ID}/avatar.webp`)
    expect(restored?.avatarUpdatedAt).toBe('2026-12-28T10:00:00.000Z')
  })

  it('does not send avatar_path: null when editing displayName on a profile without avatar metadata', async () => {
    const legacyProfile = makeProfile()
    delete (legacyProfile as Partial<Profile>).avatarPath
    delete (legacyProfile as Partial<Profile>).avatarUpdatedAt
    await db.profiles.put(legacyProfile)

    useAuthStore.setState({
      session: { user: { id: USER_ID, user_metadata: {} } } as never,
      profile: legacyProfile,
    })

    const res = await useAuthStore.getState().updateUserProfile('Alice Renamed')
    expect(res.error).toBeNull()
    const updated = await profileRepo.getByUserId(USER_ID)
    expect(updated?.displayName).toBe('Alice Renamed')
    expect(updated?.avatarPath).toBeUndefined()
    expect(updated?.avatarUpdatedAt).toBeUndefined()
  })
})
