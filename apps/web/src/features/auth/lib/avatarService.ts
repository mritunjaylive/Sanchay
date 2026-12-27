/**
 * features/auth/lib/avatarService.ts — Lazy-loaded profile picture processing,
 * Cache Storage offline caching, Supabase Storage sync, and legacy migration.
 *
 * Dynamically imported from EditProfileModal, useSyncedAvatar, and syncEngine so
 * image processing and Storage helpers stay out of the startup JS bundle.
 */

import type { Profile } from '@sanchay/shared'
import { profileRepo } from '../../../db/repositories/profileRepo'

export const AVATAR_BUCKET = 'avatars'
export const AVATAR_CACHE_NAME = 'sanchay-avatars'
export const AVATAR_SIZE_PX = 256
export const MAX_AVATAR_BYTES = 256 * 1024 // 256 KB (matches bucket limit)

export const LOCAL_AVATAR_PREFIX = 'sanchay_user_avatar_'
export const PENDING_DELETE_PREFIX = 'sanchay_avatar_pending_delete_'
export const PENDING_UPLOAD_PREFIX = 'sanchay_avatar_pending_upload_'

const CACHE_ORIGIN = 'https://sanchay.local/avatars/'
const QUALITY_STEPS = [0.85, 0.7, 0.55, 0.4] as const

export interface ProcessedAvatar {
  blob: Blob
  contentType: 'image/webp' | 'image/jpeg'
  ext: 'webp' | 'jpg'
  dataUrl: string
  width: number
  height: number
}

interface PendingUploadMeta {
  contentType: 'image/webp' | 'image/jpeg'
  ext: 'webp' | 'jpg'
  updatedAt: string
}

interface PendingDeleteMeta {
  paths: string[]
  updatedAt?: string
}

// In-memory cache of object URLs keyed by versioned cache URL so React renders
// reuse stable URLs without leaking blobs across renders or users.
const _objectUrlCache = new Map<string, { url: string; userId: string }>()
// Track in-flight downloads/migrations so concurrent mounts share one request.
const _inFlightSync = new Map<string, Promise<string | null>>()
const _avatarListeners = new Set<(userId?: string) => void>()

export function subscribeAvatarChanges(listener: (userId?: string) => void): () => void {
  _avatarListeners.add(listener)
  return () => {
    _avatarListeners.delete(listener)
  }
}

export function notifyAvatarChanged(userId?: string): void {
  for (const listener of _avatarListeners) {
    try {
      listener(userId)
    } catch {
      // ignore listener errors
    }
  }
}

export function getLocalAvatarKey(userId: string): string {
  return `${LOCAL_AVATAR_PREFIX}${userId}`
}

export function getPendingDeleteKey(userId: string): string {
  return `${PENDING_DELETE_PREFIX}${userId}`
}

export function getPendingUploadKey(userId: string): string {
  return `${PENDING_UPLOAD_PREFIX}${userId}`
}

export function buildAvatarCacheKey(userId: string, updatedAt: string): string {
  return `${CACHE_ORIGIN}${encodeURIComponent(userId)}?v=${encodeURIComponent(updatedAt)}`
}

export function getLocalAvatarDataUrl(userId: string): string | null {
  if (typeof localStorage === 'undefined') return null
  try {
    return localStorage.getItem(getLocalAvatarKey(userId))
  } catch {
    return null
  }
}

export function hasPendingAvatarDelete(userId: string): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return Boolean(localStorage.getItem(getPendingDeleteKey(userId)))
  } catch {
    return false
  }
}

export function hasPendingAvatarUpload(userId: string): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return Boolean(localStorage.getItem(getPendingUploadKey(userId)))
  } catch {
    return false
  }
}

function getPendingDeleteMeta(userId: string): PendingDeleteMeta | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(getPendingDeleteKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      const paths = parsed.filter((p): p is string => typeof p === 'string' && p.startsWith(`${userId}/`))
      return paths.length > 0 ? { paths } : null
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { paths?: unknown; updatedAt?: unknown }
      if (Array.isArray(obj.paths)) {
        const paths = obj.paths.filter((p): p is string => typeof p === 'string' && p.startsWith(`${userId}/`))
        if (paths.length === 0) return null
        return {
          paths,
          ...(typeof obj.updatedAt === 'string' ? { updatedAt: obj.updatedAt } : {}),
        }
      }
    }
    return null
  } catch {
    return null
  }
}

function setPendingDeleteMeta(userId: string, paths: string[], updatedAt?: string): void {
  if (typeof localStorage === 'undefined') return
  const existing = getPendingDeleteMeta(userId)
  const merged = Array.from(
    new Set([...(existing?.paths ?? []), ...paths.filter((p) => p.startsWith(`${userId}/`))]),
  )
  const effectiveUpdatedAt = updatedAt ?? existing?.updatedAt
  const payload: PendingDeleteMeta = {
    paths: merged,
    ...(effectiveUpdatedAt !== undefined ? { updatedAt: effectiveUpdatedAt } : {}),
  }
  try {
    localStorage.setItem(getPendingDeleteKey(userId), JSON.stringify(payload))
  } catch {
    // ignore storage quota errors
  }
}

function clearPendingDeletePaths(userId: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(getPendingDeleteKey(userId))
  } catch {
    // ignore
  }
}

function getPendingUploadMeta(userId: string): PendingUploadMeta | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(getPendingUploadKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PendingUploadMeta>
    if (
      (parsed.contentType === 'image/webp' || parsed.contentType === 'image/jpeg') &&
      (parsed.ext === 'webp' || parsed.ext === 'jpg') &&
      typeof parsed.updatedAt === 'string'
    ) {
      return parsed as PendingUploadMeta
    }
    return null
  } catch {
    return null
  }
}

export function setPendingUploadMeta(userId: string, meta: PendingUploadMeta): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(getPendingUploadKey(userId), JSON.stringify(meta))
  } catch {
    // ignore
  }
}

export function clearPendingUploadMeta(userId: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(getPendingUploadKey(userId))
  } catch {
    // ignore
  }
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false
}

function safeRevokeObjectUrl(url: string): void {
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && url.startsWith('blob:')) {
      URL.revokeObjectURL(url)
    }
  } catch {
    // ignore
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Failed to read image data'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image data'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Decodes a `data:` URI into a same-realm Blob without going through `fetch()`
 * (avoids strict CSP `connect-src` blocks and Node/jsdom cross-realm Blob bugs).
 */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  if (!dataUrl.startsWith('data:')) {
    const res = await fetch(dataUrl)
    if (!res.ok) throw new Error('Invalid local image data')
    return res.blob()
  }
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx === -1) throw new Error('Invalid data URL')
  const header = dataUrl.slice(5, commaIdx)
  const payload = dataUrl.slice(commaIdx + 1)
  const parts = header.split(';')
  const mime = parts[0] || 'application/octet-stream'
  const isBase64 = parts.includes('base64')
  if (isBase64) {
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(payload)], { type: mime })
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Unable to decode image file'))
    img.src = src
  })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null)
      return
    }
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

/**
 * Center-crops an uploaded image to a square and resizes it to 256x256.
 * Encodes as WebP when supported, falling back to JPEG, and reduces quality
 * if needed to stay under the 256 KB bucket limit.
 */
export async function processAvatarImage(file: Blob): Promise<ProcessedAvatar> {
  const rawUrl = await blobToDataUrl(file)
  const img = await loadImageElement(rawUrl)
  const srcW = img.naturalWidth || img.width
  const srcH = img.naturalHeight || img.height
  if (!srcW || !srcH) {
    throw new Error('Invalid image dimensions')
  }

  const side = Math.min(srcW, srcH)
  const sx = Math.floor((srcW - side) / 2)
  const sy = Math.floor((srcH - side) / 2)

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE_PX
  canvas.height = AVATAR_SIZE_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable')
  }
  ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX)

  let chosenBlob: Blob | null = null
  let chosenType: 'image/webp' | 'image/jpeg' = 'image/webp'
  let chosenExt: 'webp' | 'jpg' = 'webp'

  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    for (const quality of QUALITY_STEPS) {
      const candidate = await canvasToBlob(canvas, mime, quality)
      if (!candidate || candidate.type !== mime) {
        // Browser does not support this encoder (e.g. falls back to image/png)
        break
      }
      if (candidate.size <= MAX_AVATAR_BYTES) {
        chosenBlob = candidate
        chosenType = mime
        chosenExt = mime === 'image/webp' ? 'webp' : 'jpg'
        break
      }
      // Keep smallest attempt in case we want a clearer error message below
      if (!chosenBlob || candidate.size < chosenBlob.size) {
        chosenBlob = candidate
        chosenType = mime
        chosenExt = mime === 'image/webp' ? 'webp' : 'jpg'
      }
    }
    if (chosenBlob && chosenBlob.size <= MAX_AVATAR_BYTES && chosenBlob.type === chosenType) {
      break
    }
  }

  if (!chosenBlob) {
    throw new Error('Could not encode profile picture')
  }
  if (chosenBlob.size > MAX_AVATAR_BYTES) {
    throw new Error('Profile picture could not be compressed under 256 KB')
  }

  const dataUrl = await blobToDataUrl(chosenBlob)
  return {
    blob: chosenBlob,
    contentType: chosenType,
    ext: chosenExt,
    dataUrl,
    width: AVATAR_SIZE_PX,
    height: AVATAR_SIZE_PX,
  }
}

function getOrCreateObjectUrl(cacheKey: string, userId: string, blob: Blob): string {
  const existing = _objectUrlCache.get(cacheKey)
  if (existing) return existing.url
  const url =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : ''
  if (url) {
    _objectUrlCache.set(cacheKey, { url, userId })
  }
  return url
}

export async function getCachedAvatarUrl(
  userId: string,
  avatarUpdatedAt: string | null | undefined,
): Promise<string | null> {
  if (!avatarUpdatedAt) return null
  const cacheKey = buildAvatarCacheKey(userId, avatarUpdatedAt)
  const mem = _objectUrlCache.get(cacheKey)
  if (mem) return mem.url

  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(AVATAR_CACHE_NAME)
    const hit = await cache.match(cacheKey)
    if (!hit) return null
    const blob = await hit.blob()
    const url = getOrCreateObjectUrl(cacheKey, userId, blob)
    return url || (await blobToDataUrl(blob))
  } catch {
    return null
  }
}

export async function putCachedAvatar(
  userId: string,
  avatarUpdatedAt: string,
  blob: Blob,
): Promise<string> {
  const cacheKey = buildAvatarCacheKey(userId, avatarUpdatedAt)

  // Drop older in-memory object URLs for this user
  for (const [key, entry] of _objectUrlCache.entries()) {
    if (entry.userId === userId && key !== cacheKey) {
      safeRevokeObjectUrl(entry.url)
      _objectUrlCache.delete(key)
    }
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AVATAR_CACHE_NAME)
      const userPrefix = `${CACHE_ORIGIN}${encodeURIComponent(userId)}?`
      const keys = await cache.keys()
      await Promise.all(
        keys
          .filter((req) => req.url.startsWith(userPrefix) && req.url !== cacheKey)
          .map((req) => cache.delete(req)),
      )
      await cache.put(
        cacheKey,
        new Response(blob, {
          headers: { 'Content-Type': blob.type || 'image/webp' },
        }),
      )
    } catch {
      // Cache Storage may be unavailable in private browsing or test sandboxes
    }
  }

  const url = getOrCreateObjectUrl(cacheKey, userId, blob)
  return url || (await blobToDataUrl(blob))
}

/**
 * Clears cached avatar images from Cache Storage and memory.
 *
 * By default (`preservePending: true`), user-scoped `localStorage` keys for
 * un-uploaded pictures and pending offline changes are KEPT so sign-out and
 * account switch never lose them. Pass `{ preservePending: false }` only for
 * account deletion.
 */
export async function clearAvatarCache(
  userId?: string,
  opts?: { preservePending?: boolean },
): Promise<void> {
  const preservePending = opts?.preservePending !== false

  for (const [key, entry] of _objectUrlCache.entries()) {
    if (!userId || entry.userId === userId) {
      safeRevokeObjectUrl(entry.url)
      _objectUrlCache.delete(key)
    }
  }

  if (typeof caches !== 'undefined') {
    try {
      if (!userId) {
        await caches.delete(AVATAR_CACHE_NAME).catch(() => false)
      } else {
        const cache = await caches.open(AVATAR_CACHE_NAME)
        const userPrefix = `${CACHE_ORIGIN}${encodeURIComponent(userId)}?`
        const keys = await cache.keys()
        await Promise.all(
          keys.filter((req) => req.url.startsWith(userPrefix)).map((req) => cache.delete(req)),
        )
      }
    } catch {
      // ignore
    }
  }

  if (!preservePending && typeof localStorage !== 'undefined') {
    try {
      if (userId) {
        localStorage.removeItem(getLocalAvatarKey(userId))
        localStorage.removeItem(getPendingDeleteKey(userId))
        localStorage.removeItem(getPendingUploadKey(userId))
      } else {
        const toRemove: string[] = []
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (
            k &&
            (k.startsWith(LOCAL_AVATAR_PREFIX) ||
              k.startsWith(PENDING_DELETE_PREFIX) ||
              k.startsWith(PENDING_UPLOAD_PREFIX))
          ) {
            toRemove.push(k)
          }
        }
        for (const k of toRemove) localStorage.removeItem(k)
      }
    } catch {
      // ignore
    }
  }

  notifyAvatarChanged(userId)
}

/** Removes only the cached image bytes (keeps pending delete/upload markers). */
async function clearAvatarImageOnly(userId: string): Promise<void> {
  for (const [key, entry] of _objectUrlCache.entries()) {
    if (entry.userId === userId) {
      safeRevokeObjectUrl(entry.url)
      _objectUrlCache.delete(key)
    }
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AVATAR_CACHE_NAME)
      const userPrefix = `${CACHE_ORIGIN}${encodeURIComponent(userId)}?`
      const keys = await cache.keys()
      await Promise.all(
        keys.filter((req) => req.url.startsWith(userPrefix)).map((req) => cache.delete(req)),
      )
    } catch {
      // ignore
    }
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(getLocalAvatarKey(userId))
    } catch {
      // ignore
    }
  }
}

async function getSupabase() {
  const { supabase } = await import('../../../lib/supabase')
  return supabase
}

function candidateAvatarPaths(userId: string, avatarPath?: string | null): string[] {
  const paths = new Set<string>()
  if (avatarPath && avatarPath.startsWith(`${userId}/`)) {
    paths.add(avatarPath)
  }
  paths.add(`${userId}/avatar.webp`)
  paths.add(`${userId}/avatar.jpg`)
  paths.add(`${userId}/avatar.png`)
  return Array.from(paths)
}

export async function uploadAvatarBlob(
  userId: string,
  processed: ProcessedAvatar,
  previousPath?: string | null,
  options?: { keepLocalCopy?: boolean },
): Promise<{ path: string; updatedAt: string; previewUrl: string }> {
  const path = `${userId}/avatar.${processed.ext}`
  const updatedAt = new Date().toISOString()

  const supabase = await getSupabase()
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, processed.blob, {
    contentType: processed.contentType,
    upsert: true,
    cacheControl: '3600',
  })
  if (error) {
    throw error
  }

  // Best-effort cleanup of old extension file if user switched format (e.g. .jpg -> .webp)
  if (previousPath && previousPath !== path && previousPath.startsWith(`${userId}/`)) {
    void supabase.storage.from(AVATAR_BUCKET).remove([previousPath]).catch(() => {})
  }

  clearPendingDeletePaths(userId)
  clearPendingUploadMeta(userId)
  const previewUrl = await putCachedAvatar(userId, updatedAt, processed.blob)

  if (!options?.keepLocalCopy && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(getLocalAvatarKey(userId))
    } catch {
      // ignore
    }
  }

  notifyAvatarChanged(userId)
  return { path, updatedAt, previewUrl }
}

/**
 * Deletes the user's avatar file from Supabase Storage.
 * If offline or the request fails, queues the path(s) in localStorage so
 * `flushPendingAvatarDeletes()` completes deletion once back online.
 */
export async function deleteRemoteAvatar(
  userId: string,
  avatarPath?: string | null,
  updatedAt?: string,
): Promise<{ deleted: boolean; queued: boolean }> {
  const paths = candidateAvatarPaths(userId, avatarPath)

  if (!isOnline()) {
    setPendingDeleteMeta(userId, paths, updatedAt)
    return { deleted: false, queued: true }
  }

  try {
    const supabase = await getSupabase()
    const { error } = await supabase.storage.from(AVATAR_BUCKET).remove(paths)
    if (error) {
      setPendingDeleteMeta(userId, paths, updatedAt)
      return { deleted: false, queued: true }
    }
    clearPendingDeletePaths(userId)
    return { deleted: true, queued: false }
  } catch {
    setPendingDeleteMeta(userId, paths, updatedAt)
    return { deleted: false, queued: true }
  }
}

export async function flushPendingAvatarDeletes(userId: string): Promise<boolean> {
  const pending = getPendingDeleteMeta(userId)
  if (!pending || pending.paths.length === 0) return true
  if (!isOnline()) return false

  try {
    const supabase = await getSupabase()
    const { error } = await supabase.storage.from(AVATAR_BUCKET).remove(pending.paths)
    if (error) return false
    clearPendingDeletePaths(userId)
    return true
  } catch {
    return false
  }
}

/**
 * Saves an avatar selection while offline (or after upload failure) so it shows
 * immediately on this device and retries upload once online.
 */
export function savePendingOfflineAvatar(userId: string, processed: ProcessedAvatar): string {
  const updatedAt = new Date().toISOString()
  clearPendingDeletePaths(userId)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(getLocalAvatarKey(userId), processed.dataUrl)
    } catch {
      // ignore
    }
  }
  setPendingUploadMeta(userId, {
    contentType: processed.contentType,
    ext: processed.ext,
    updatedAt,
  })
  notifyAvatarChanged(userId)
  return updatedAt
}

/** Clears local image cache & queues remote Storage deletion for offline removal. */
export async function removeAvatarLocallyAndQueue(
  userId: string,
  previousAvatarPath?: string | null,
): Promise<{ queued: boolean; updatedAt: string }> {
  const updatedAt = new Date().toISOString()
  clearPendingUploadMeta(userId)
  await clearAvatarImageOnly(userId)
  const res = await deleteRemoteAvatar(userId, previousAvatarPath, updatedAt)
  notifyAvatarChanged(userId)
  return { queued: res.queued, updatedAt }
}

/**
 * Resolves the avatar URL for `userId`, syncing with Supabase Storage and
 * handling one-time legacy localStorage migration safely.
 *
 * CRITICAL MIGRATION INVARIANT:
 * A legacy local picture (`sanchay_user_avatar_${userId}` without a pending
 * offline upload marker) is migrated ONLY when `profileSyncedFromServer === true`
 * AND the server profile has no `avatarPath`. If the server profile already
 * has an `avatarPath`, the server photo wins so a fresh device can never
 * overwrite another device's avatar. The local copy is removed only after
 * upload + `profileRepo.update` (or server download) succeed.
 */
export async function syncAvatarFromServer(
  userId: string,
  profile: Profile | null | undefined,
  options?: { profileSyncedFromServer?: boolean },
): Promise<string | null> {
  const inflightKey = `${userId}:${profile?.avatarPath ?? ''}:${profile?.avatarUpdatedAt ?? ''}:${options?.profileSyncedFromServer ? 1 : 0}`
  const existing = _inFlightSync.get(inflightKey)
  if (existing) return existing

  const task = _syncAvatarFromServerImpl(userId, profile, options).finally(() => {
    _inFlightSync.delete(inflightKey)
  })
  _inFlightSync.set(inflightKey, task)
  return task
}

async function _syncAvatarFromServerImpl(
  userId: string,
  profile: Profile | null | undefined,
  options?: { profileSyncedFromServer?: boolean },
): Promise<string | null> {
  const profileSyncedFromServer = Boolean(options?.profileSyncedFromServer)

  // 1. Flush any queued offline delete when online (unless a newer server upload arrived)
  const pendingDelete = getPendingDeleteMeta(userId)
  if (pendingDelete && isOnline()) {
    const serverTs = profile?.avatarUpdatedAt ? Date.parse(profile.avatarUpdatedAt) : 0
    const deleteTs = pendingDelete.updatedAt ? Date.parse(pendingDelete.updatedAt) : Number.NaN
    const serverIsNewer =
      Boolean(profile?.avatarPath) &&
      Number.isFinite(serverTs) &&
      Number.isFinite(deleteTs) &&
      serverTs > deleteTs

    if (serverIsNewer) {
      // Another device uploaded a newer avatar after this offline delete; server wins
      clearPendingDeletePaths(userId)
    } else {
      const flushed = await flushPendingAvatarDeletes(userId)
      if (!flushed) {
        return null
      }
      if (profile?.avatarPath) {
        // Offline profile update was discarded on sign-out/switch before reaching server;
        // persist the null clearing now so the deleted photo isn't resurrected.
        await profileRepo.update(userId, {
          avatarPath: null,
          avatarUpdatedAt: pendingDelete.updatedAt ?? new Date().toISOString(),
        })
        await clearAvatarImageOnly(userId)
        return null
      }
    }
  } else if (pendingDelete && !isOnline()) {
    return null
  }

  // 2. Pending offline upload takes precedence over legacy/server pull if it is newer
  const pendingUpload = getPendingUploadMeta(userId)
  const localDataUrl = getLocalAvatarDataUrl(userId)

  if (pendingUpload && localDataUrl) {
    if (isOnline()) {
      const serverTs = profile?.avatarUpdatedAt ? Date.parse(profile.avatarUpdatedAt) : 0
      const pendingTs = Date.parse(pendingUpload.updatedAt)
      if (!profileSyncedFromServer) {
        return localDataUrl
      }
      if (Number.isFinite(serverTs) && Number.isFinite(pendingTs) && serverTs > pendingTs) {
        // Another device uploaded a newer avatar after this offline edit; server wins
        clearPendingUploadMeta(userId)
      } else {
        try {
          const blob = await dataUrlToBlob(localDataUrl)
          const processed: ProcessedAvatar = {
            blob,
            contentType: pendingUpload.contentType,
            ext: pendingUpload.ext,
            dataUrl: localDataUrl,
            width: AVATAR_SIZE_PX,
            height: AVATAR_SIZE_PX,
          }
          const uploaded = await uploadAvatarBlob(userId, processed, profile?.avatarPath, {
            keepLocalCopy: true,
          })
          await profileRepo.update(userId, {
            avatarPath: uploaded.path,
            avatarUpdatedAt: uploaded.updatedAt,
          })
          if (typeof localStorage !== 'undefined') {
            try {
              localStorage.removeItem(getLocalAvatarKey(userId))
            } catch {
              // ignore
            }
          }
          return uploaded.previewUrl
        } catch {
          return localDataUrl
        }
      }
    } else {
      return localDataUrl
    }
  }

  // 3. Server profile has an avatarPath: check cache first, download only when version changed
  if (profile?.avatarPath && profile.avatarUpdatedAt) {
    const cached = await getCachedAvatarUrl(userId, profile.avatarUpdatedAt)
    if (cached) {
      // Server photo is already cached; safe to drop stale legacy local copy
      if (profileSyncedFromServer && localDataUrl && !pendingUpload) {
        try {
          localStorage.removeItem(getLocalAvatarKey(userId))
        } catch {
          // ignore
        }
      }
      return cached
    }

    if (!isOnline()) {
      return localDataUrl ?? null
    }

    try {
      const supabase = await getSupabase()
      const { data, error } = await supabase.storage
        .from(AVATAR_BUCKET)
        .download(profile.avatarPath)
      if (error || !data) {
        return localDataUrl ?? null
      }
      const url = await putCachedAvatar(userId, profile.avatarUpdatedAt, data)
      // Server download succeeded; safe to remove any stale legacy local copy
      if (profileSyncedFromServer && localDataUrl && !pendingUpload) {
        try {
          localStorage.removeItem(getLocalAvatarKey(userId))
        } catch {
          // ignore
        }
      }
      notifyAvatarChanged(userId)
      return url
    } catch {
      return localDataUrl ?? null
    }
  }

  // 4. Server profile has NO avatarPath: migrate legacy local picture ONLY after server sync
  if (
    profileSyncedFromServer &&
    !profile?.avatarPath &&
    localDataUrl &&
    !pendingUpload &&
    !hasPendingAvatarDelete(userId) &&
    isOnline()
  ) {
    try {
      const blob = await dataUrlToBlob(localDataUrl)
      const processed = await processAvatarImage(blob)
      const uploaded = await uploadAvatarBlob(userId, processed, null, { keepLocalCopy: true })
      await profileRepo.update(userId, {
        avatarPath: uploaded.path,
        avatarUpdatedAt: uploaded.updatedAt,
      })
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.removeItem(getLocalAvatarKey(userId))
        } catch {
          // ignore
        }
      }
      return uploaded.previewUrl
    } catch {
      // Keep local copy intact so user never loses their picture on failure
      return localDataUrl
    }
  }

  // 5. Explicit server removal (avatarPath === null) and no pending upload: clear stale cache
  if (profile?.avatarPath === null && !pendingUpload) {
    await clearAvatarImageOnly(userId)
    return null
  }

  return localDataUrl ?? null
}
