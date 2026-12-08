/**
 * workers/crypto.worker.ts — Dedicated Web Worker for PBKDF2 & AES-GCM crypto.
 *
 * Keeps CPU-intensive key derivation (310,000+ PBKDF2 iterations) and
 * backup/payload encryption off the UI main thread so mobile interactions stay at 60fps.
 */

export type CryptoWorkerRequest =
  | { id: number; op: 'hashPin'; pin: string; saltHex: string; iterations: number }
  | { id: number; op: 'encryptText'; plaintext: string; passphrase: string; iterations: number }
  | { id: number; op: 'decryptText'; packedBase64: string; passphrase: string }

export type CryptoWorkerResponse =
  | { id: number; ok: true; result: string }
  | { id: number; ok: false; error: string }

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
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

async function deriveAesGcmKey(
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

async function handleHashPin(pin: string, saltHex: string, iterations: number): Promise<string> {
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
    256,
  )
  return bytesToHex(new Uint8Array(derivedBits))
}

async function handleEncryptText(
  plaintext: string,
  passphrase: string,
  iterations: number,
): Promise<string> {
  const salt = new Uint8Array(16)
  const iv = new Uint8Array(12)
  crypto.getRandomValues(salt)
  crypto.getRandomValues(iv)

  const key = await deriveAesGcmKey(passphrase, salt, iterations, ['encrypt'])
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

const MIN_DECRYPT_ITERATIONS = 10_000
const MAX_DECRYPT_ITERATIONS = 2_000_000
const DEFAULT_BACKUP_ITERATIONS = 600_000

async function handleDecryptText(packedJson: string, passphrase: string): Promise<string> {
  const parsed = JSON.parse(packedJson) as {
    v?: number
    iterations?: number
    salt?: string
    iv?: string
    ct?: string
  }
  if (!parsed || parsed.v !== 1 || !parsed.salt || !parsed.iv || !parsed.ct) {
    throw new Error('Invalid encrypted backup payload')
  }
  const salt = base64ToBytes(parsed.salt)
  const iv = base64ToBytes(parsed.iv)
  const ct = base64ToBytes(parsed.ct)

  let iterations = DEFAULT_BACKUP_ITERATIONS
  if (parsed.iterations !== undefined && parsed.iterations !== null) {
    if (
      typeof parsed.iterations !== 'number' ||
      !Number.isInteger(parsed.iterations) ||
      parsed.iterations < MIN_DECRYPT_ITERATIONS
    ) {
      throw new Error('Encrypted backup iteration count is invalid or too low')
    }
    if (parsed.iterations > MAX_DECRYPT_ITERATIONS) {
      throw new Error('Encrypted backup iteration count exceeds safe limit')
    }
    iterations = parsed.iterations
  }

  const key = await deriveAesGcmKey(passphrase, salt, iterations, ['decrypt'])
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ct as unknown as BufferSource,
  )
  return new TextDecoder().decode(plainBuf)
}

self.addEventListener('message', async (event: MessageEvent<CryptoWorkerRequest>) => {
  const req = event.data
  if (!req || typeof req.id !== 'number') return

  try {
    let result: string
    switch (req.op) {
      case 'hashPin':
        result = await handleHashPin(req.pin, req.saltHex, req.iterations)
        break
      case 'encryptText':
        result = await handleEncryptText(req.plaintext, req.passphrase, req.iterations)
        break
      case 'decryptText':
        result = await handleDecryptText(req.packedBase64, req.passphrase)
        break
      default:
        throw new Error('Unknown crypto worker operation')
    }
    const resp: CryptoWorkerResponse = { id: req.id, ok: true, result }
    self.postMessage(resp)
  } catch (err) {
    const resp: CryptoWorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(resp)
  }
})
