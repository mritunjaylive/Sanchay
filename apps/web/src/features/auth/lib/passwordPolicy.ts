/**
 * Shared validation rules and strength scoring for account passwords,
 * device PIN locks, and encrypted backup passphrases.
 */

export const PASSWORD_MIN_LENGTH = 10
export const PIN_MIN_LENGTH = 4
export const PIN_MAX_LENGTH = 6
export const BACKUP_PASSPHRASE_MIN_LENGTH = 12

export type SecretStrength = 'weak' | 'fair' | 'strong'

export interface ValidationFeedback {
  isValid: boolean
  strength: SecretStrength
  score: number // 0..4
  errorCode: 'too_short' | 'invalid_pin' | null
}

export function evaluateSecretStrength(secret: string, minLen: number): {
  strength: SecretStrength
  score: number
} {
  if (!secret || secret.length < minLen) {
    return { strength: 'weak', score: secret.length > 0 ? 1 : 0 }
  }

  let diversity = 0
  if (/[a-z]/.test(secret)) diversity++
  if (/[A-Z]/.test(secret)) diversity++
  if (/\d/.test(secret)) diversity++
  if (/[^a-zA-Z0-9]/.test(secret)) diversity++

  const lengthBonus = secret.length >= minLen + 4 ? 1 : 0
  const rawScore = Math.min(4, Math.max(2, diversity + lengthBonus))

  if (rawScore >= 4) return { strength: 'strong', score: 4 }
  if (rawScore >= 3) return { strength: 'fair', score: 3 }
  return { strength: 'weak', score: 2 }
}

export function validatePassword(password: string): ValidationFeedback {
  const { strength, score } = evaluateSecretStrength(password, PASSWORD_MIN_LENGTH)
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { isValid: false, strength, score, errorCode: 'too_short' }
  }
  return { isValid: true, strength, score, errorCode: null }
}

export function validateBackupPassphrase(passphrase: string): ValidationFeedback {
  const { strength, score } = evaluateSecretStrength(passphrase, BACKUP_PASSPHRASE_MIN_LENGTH)
  if (passphrase.length < BACKUP_PASSPHRASE_MIN_LENGTH) {
    return { isValid: false, strength, score, errorCode: 'too_short' }
  }
  return { isValid: true, strength, score, errorCode: null }
}

export function validatePin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`).test(pin)
}
