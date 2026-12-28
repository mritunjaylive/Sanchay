/**
 * lib/crypto.ts — Cryptographic utilities for local PIN authentication.
 *
 * Implements:
 * - PBKDF2-HMAC-SHA-256 hashing via native Web Crypto API (310,000 iterations),
 *   offloaded to a dedicated Web Worker when available
 * - AES-256-GCM passphrase encryption/decryption for encrypted backups
 * - Constant-time hash comparison
 * - Automatic migration path from legacy SHA-256 (v1) to PBKDF2 (v2)
 * - Escalating lockout delay schedule
 *
 * @see Sanchay_spec.md section 12.10, F-073
 */

import type { CryptoWorkerRequest, CryptoWorkerResponse } from '../workers/crypto.worker'

export const PBKDF2_ITERATIONS = 310_000
export const BACKUP_PBKDF2_ITERATIONS = 600_000
export const MIN_DECRYPT_ITERATIONS = 10_000
export const MAX_DECRYPT_ITERATIONS = 2_000_000
export const BACKUP_MIN_PASSPHRASE_LENGTH = 12
export const SALT_BYTES = 16
export const HASH_BYTES = 32

let cryptoWorkerInstance: Worker | null = null
let cryptoWorkerFailed = false
let workerReqId = 0
const pendingWorkerRequests = new Map<
  number,
  { resolve: (value: string) => void; reject: (err: Error) => void }
>()

function getCryptoWorker(): Worker | null {
  if (cryptoWorkerFailed || typeof Worker === 'undefined') return null
  if (cryptoWorkerInstance) return cryptoWorkerInstance

  try {
    const worker = new Worker(new URL('../workers/crypto.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.addEventListener('message', (event: MessageEvent<CryptoWorkerResponse>) => {
      const resp = event.data
      if (!resp || typeof resp.id !== 'number') return
      const pending = pendingWorkerRequests.get(resp.id)
      if (!pending) return
      pendingWorkerRequests.delete(resp.id)
      if (resp.ok) {
        pending.resolve(resp.result)
      } else {
        pending.reject(new Error(resp.error))
      }
    })
    worker.addEventListener('error', () => {
      cryptoWorkerFailed = true
      cryptoWorkerInstance = null
      for (const [, pending] of pendingWorkerRequests) {
        pending.reject(new Error('Crypto worker failed'))
      }
      pendingWorkerRequests.clear()
    })
    cryptoWorkerInstance = worker
    return worker
  } catch {
    cryptoWorkerFailed = true
    return null
  }
}

class WorkerUnavailableError extends Error {
  constructor(message = 'Crypto worker unavailable') {
    super(message)
    this.name = 'WorkerUnavailableError'
  }
}

async function runInCryptoWorker(
  req:
    | { op: 'hashPin'; pin: string; saltHex: string; iterations: number }
    | { op: 'encryptText'; plaintext: string; passphrase: string; iterations: number }
    | { op: 'decryptText'; packedBase64: string; passphrase: string },
): Promise<string | null> {
  const worker = getCryptoWorker()
  if (!worker) return null
  const id = ++workerReqId
  return new Promise<string>((resolve, reject) => {
    pendingWorkerRequests.set(id, { resolve, reject })
    worker.postMessage({ ...req, id } as CryptoWorkerRequest)
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : ''
    if (msg === 'Crypto worker failed') {
      throw new WorkerUnavailableError(msg)
    }
    throw err instanceof Error ? err : new Error(String(err))
  })
}

export function resolveDecryptIterations(rawIterations: unknown): number {
  if (rawIterations === undefined || rawIterations === null) {
    return BACKUP_PBKDF2_ITERATIONS
  }
  if (
    typeof rawIterations !== 'number' ||
    !Number.isInteger(rawIterations) ||
    rawIterations < MIN_DECRYPT_ITERATIONS
  ) {
    throw new Error('Encrypted backup iteration count is invalid or too low')
  }
  if (rawIterations > MAX_DECRYPT_ITERATIONS) {
    throw new Error('Encrypted backup iteration count exceeds safe limit')
  }
  return rawIterations
}

export interface StoredPinV1 {
  salt: string
  hash: string
  autoLockMinutes?: number
  pinLength?: number
  v?: never
}

export interface StoredPinV2 {
  v: 2
  iterations: number
  salt: string
  hash: string
  autoLockMinutes?: number
  pinLength?: number
}

export type StoredPinConfig = StoredPinV1 | StoredPinV2

export interface LockoutState {
  failedAttempts: number
  lockoutUntil: number | null
}

/**
 * Generates a random cryptographic salt (hex string).
 */
export function generateSalt(length = SALT_BYTES): string {
  const array = new Uint8Array(length)
  crypto.getRandomValues(array)
  return bytesToHex(array)
}

export function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Constant-time comparison to prevent timing attacks.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }
  let mismatch = 0
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return mismatch === 0
}

/**
 * Computes PBKDF2-HMAC-SHA-256 hash of a PIN string (v2).
 * Offloads to crypto.worker.ts when Web Workers are available.
 */
export async function hashPin(
  pin: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  try {
    const workerResult = await runInCryptoWorker({
      op: 'hashPin',
      pin,
      saltHex,
      iterations,
    })
    if (workerResult !== null) return workerResult
  } catch (err) {
    if (!(err instanceof WorkerUnavailableError)) throw err
  }

  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  )

  const saltBytes = hexToBytes(saltHex)
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BYTES * 8,
  )

  return bytesToHex(new Uint8Array(derivedBits))
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

async function deriveAesGcmKeyInline(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  )
}

/**
 * Derives a non-extractable AES-256-GCM CryptoKey from a passphrase using PBKDF2-SHA256.
 * Storing this CryptoKey (plus its public salt and iteration count) in IndexedDB lets
 * automatic backups encrypt and verify without ever persisting the passphrase.
 * Backups produced with this key remain 100% restorable using the password alone.
 */
export async function deriveBackupCryptoKey(
  passphrase: string,
  salt?: Uint8Array,
  iterations = BACKUP_PBKDF2_ITERATIONS,
): Promise<{ key: CryptoKey; salt: Uint8Array; iterations: number }> {
  const safeIterations = Math.min(MAX_DECRYPT_ITERATIONS, Math.max(MIN_DECRYPT_ITERATIONS, iterations))
  const resolvedSalt = salt ? new Uint8Array(salt) : crypto.getRandomValues(new Uint8Array(16))
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: resolvedSalt as unknown as BufferSource,
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable!
    ['encrypt', 'decrypt'],
  )
  return { key, salt: resolvedSalt, iterations: safeIterations }
}

/**
 * Encrypts UTF-8 plaintext using a pre-derived non-extractable AES-256-GCM CryptoKey
 * and a fresh random 96-bit IV, producing the exact `.sanchay.enc` v1 envelope format.
 */
export async function encryptWithCryptoKey(
  plaintext: string,
  key: CryptoKey,
  salt: Uint8Array,
  iterations: number,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(plaintext)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded,
  )
  return JSON.stringify({
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext)),
  })
}

/**
 * Decrypts a `.sanchay.enc` v1 envelope using a pre-derived non-extractable CryptoKey
 * (used to verify newly written automatic backups before pruning older copies).
 */
export async function decryptWithCryptoKey(packedJson: string, key: CryptoKey): Promise<string> {
  const parsed = JSON.parse(packedJson) as {
    v?: number
    iterations?: number
    salt?: string
    iv?: string
    ct?: string
  }
  if (!parsed || parsed.v !== 1 || !parsed.salt || !parsed.iv || !parsed.ct) {
    throw new Error('Invalid encrypted backup format')
  }
  const iv = base64ToBytes(parsed.iv)
  const ct = base64ToBytes(parsed.ct)
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ct as unknown as BufferSource,
  )
  return new TextDecoder().decode(plainBuf)
}

/**
 * Encrypts UTF-8 plaintext with PBKDF2 (>=100,000 iterations) + AES-256-GCM.
 * Returns a JSON envelope string suitable for `.sanchay.enc` backup files.
 */
export async function encryptWithPassphrase(
  plaintext: string,
  passphrase: string,
  iterations = BACKUP_PBKDF2_ITERATIONS,
): Promise<string> {
  const safeIterations = Math.min(MAX_DECRYPT_ITERATIONS, Math.max(100_000, iterations))
  try {
    const workerResult = await runInCryptoWorker({
      op: 'encryptText',
      plaintext,
      passphrase,
      iterations: safeIterations,
    })
    if (workerResult !== null) return workerResult
  } catch (err) {
    if (!(err instanceof WorkerUnavailableError)) throw err
  }

  const salt = new Uint8Array(16)
  const iv = new Uint8Array(12)
  crypto.getRandomValues(salt)
  crypto.getRandomValues(iv)

  const key = await deriveAesGcmKeyInline(passphrase, salt, safeIterations, ['encrypt'])
  const encoded = new TextEncoder().encode(plaintext)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded,
  )

  return JSON.stringify({
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: safeIterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext)),
  })
}

/**
 * Decrypts a JSON `.sanchay.enc` payload encrypted by `encryptWithPassphrase`.
 * Falls back inline if the crypto worker crashes/is unavailable, while propagating
 * real passphrase/integrity errors.
 */
export async function decryptWithPassphrase(
  packedJson: string,
  passphrase: string,
): Promise<string> {
  try {
    const workerResult = await runInCryptoWorker({
      op: 'decryptText',
      packedBase64: packedJson,
      passphrase,
    })
    if (workerResult !== null) return workerResult
  } catch (err) {
    if (!(err instanceof WorkerUnavailableError)) {
      throw err
    }
  }

  const parsed = JSON.parse(packedJson) as {
    v?: number
    iterations?: number
    salt?: string
    iv?: string
    ct?: string
  }
  if (!parsed || parsed.v !== 1 || !parsed.salt || !parsed.iv || !parsed.ct) {
    throw new Error('Invalid encrypted backup format')
  }
  const salt = base64ToBytes(parsed.salt)
  const iv = base64ToBytes(parsed.iv)
  const ct = base64ToBytes(parsed.ct)
  const iterations = resolveDecryptIterations(parsed.iterations)

  const key = await deriveAesGcmKeyInline(passphrase, salt, iterations, ['decrypt'])
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ct as unknown as BufferSource,
  )
  return new TextDecoder().decode(plainBuf)
}

/**
 * Legacy v1 salted single SHA-256 hash calculation (for migration).
 */
export async function hashPinV1(pin: string, salt: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(`${salt}:${pin}`)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  return bytesToHex(new Uint8Array(hashBuffer))
}

/**
 * Verifies PIN and returns whether it matches, plus whether migration to v2 is needed.
 */
export async function verifyPinWithConfig(
  pin: string,
  config: StoredPinConfig,
): Promise<{ isValid: boolean; needsMigration: boolean }> {
  if (config.v === 2) {
    const computedHash = await hashPin(pin, config.salt, config.iterations)
    return {
      isValid: constantTimeEqual(computedHash, config.hash),
      needsMigration: false,
    }
  }

  // Legacy v1
  const computedHash = await hashPinV1(pin, config.salt)
  const isValid = constantTimeEqual(computedHash, config.hash)
  return {
    isValid,
    needsMigration: isValid, // only migrate if PIN was correct
  }
}

/**
 * Backward compatible verifyPin helper.
 */
export async function verifyPin(pin: string, salt: string, expectedHash: string): Promise<boolean> {
  const computed = await hashPin(pin, salt)
  return constantTimeEqual(computed, expectedHash)
}

/**
 * Returns escalating lockout delay in seconds according to attempt count:
 * - 1 to 4 attempts: 0s
 * - 5 attempts: 30s
 * - 6 attempts: 60s (1 min)
 * - 7 attempts: 300s (5 min)
 * - 8 attempts: 900s (15 min)
 * - 9+ attempts: 3600s (1 hour)
 */
export function getLockoutDurationSeconds(failedAttempts: number): number {
  if (failedAttempts < 5) return 0
  if (failedAttempts === 5) return 30
  if (failedAttempts === 6) return 60
  if (failedAttempts === 7) return 300
  if (failedAttempts === 8) return 900
  return 3600
}
