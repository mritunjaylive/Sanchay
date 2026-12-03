/**
 * lib/webauthn.ts — Local platform WebAuthn helper for biometric app unlock.
 *
 * Uses `navigator.credentials.create` / `.get` with platform authenticators
 * (Face ID, Touch ID, Windows Hello, Android Biometrics) and stores no secrets
 * on remote servers. Always falls back cleanly to PIN if unavailable or cancelled.
 */

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    typeof navigator === 'undefined' ||
    typeof navigator.credentials?.create !== 'function'
  ) {
    return false
  }
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    }
    return false
  } catch {
    return false
  }
}

export async function enrollBiometricLock(userLabel = 'Sanchay User'): Promise<string> {
  const available = await isPlatformBiometricAvailable()
  if (!available) {
    throw new Error('Biometric authentication is not available on this device')
  }

  const challenge = new Uint8Array(32)
  const userId = new Uint8Array(16)
  crypto.getRandomValues(challenge)
  crypto.getRandomValues(userId)

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Sanchay',
        id: window.location.hostname,
      },
      user: {
        id: userId,
        name: userLabel,
        displayName: userLabel,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null

  if (!cred) {
    throw new Error('Biometric enrollment was cancelled')
  }

  return toBase64Url(new Uint8Array(cred.rawId))
}

export async function verifyBiometricUnlock(credentialIdB64Url: string): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    typeof navigator === 'undefined' ||
    typeof navigator.credentials?.get !== 'function'
  ) {
    return false
  }

  try {
    const challenge = new Uint8Array(32)
    crypto.getRandomValues(challenge)
    const credIdBytes = fromBase64Url(credentialIdB64Url)

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials: [
          {
            id: credIdBytes as unknown as BufferSource,
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
      },
    })

    return Boolean(assertion)
  } catch {
    return false
  }
}
