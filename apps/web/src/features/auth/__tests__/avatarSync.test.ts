import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Profile } from '@sanchay/shared'
import { db } from '../../../db/db'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { collectFullBackupPayload, restoreBackupPayload } from '../../../lib/backup'
import { useAuthStore } from '../stores/authStore'
import {
  AVATAR_CACHE_NAME,
  buildAvatarCacheKey,
  clearAvatarCache,
  flushPendingAvatarDeletes,
  getLocalAvatarKey,
  getPendingDeleteKey,
  hasPendingAvatarDelete,
  processAvatarImage,
  removeAvatarLocallyAndQueue,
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
    await clearAvatarCache()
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

  it('clears cached avatar on sign-out and account switch', async () => {
    const profile = makeProfile({
      avatarPath: `${USER_ID}/avatar.webp`,
      avatarUpdatedAt: '2026-12-28T10:00:00.000Z',
    })
    await db.profiles.put(profile)
    localStorage.setItem(getLocalAvatarKey(USER_ID), DATA_URL_A)
    localStorage.setItem('sanchay_last_user_id', USER_ID)

    await syncAvatarFromServer(USER_ID, profile, { profileSyncedFromServer: true })
    const cacheKey = buildAvatarCacheKey(USER_ID, profile.avatarUpdatedAt!)
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.has(cacheKey)).toBe(true)

    // 1. Account switch clears cache and resets profileSyncedUserId
    useAuthStore.setState({ profileSyncedUserId: USER_ID })
    const switchResult = await useAuthStore.getState().ensureLocalUser(OTHER_USER_ID)
    expect(switchResult).toBe('switched')
    expect(useAuthStore.getState().profileSyncedUserId).toBeNull()
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size ?? 0).toBe(0)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBeNull()

    // 2. Sign-out clears cache and resets profileSyncedUserId
    await db.profiles.put(profile)
    localStorage.setItem(getLocalAvatarKey(USER_ID), DATA_URL_A)
    await syncAvatarFromServer(USER_ID, profile, { profileSyncedFromServer: true })
    useAuthStore.setState({
      session: { user: { id: USER_ID } } as never,
      profile,
      profileSyncedUserId: USER_ID,
    })
    const signOutRes = await useAuthStore.getState().signOut({ discardUnsynced: true })
    expect(signOutRes.ok).toBe(true)
    expect(useAuthStore.getState().profileSyncedUserId).toBeNull()
    expect(mockCaches._store.get(AVATAR_CACHE_NAME)?.size ?? 0).toBe(0)
    expect(localStorage.getItem(getLocalAvatarKey(USER_ID))).toBeNull()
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
