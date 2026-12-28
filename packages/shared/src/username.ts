/**
 * packages/shared/src/username.ts
 *
 * Pure username format validation and normalization helpers shared by web and
 * tests. Reserved names and offensive words live ONLY on the server in
 * `public.reserved_usernames` and are NEVER shipped in the client bundle.
 */

export const USERNAME_MIN_LENGTH = 3
export const USERNAME_MAX_LENGTH = 20
export const USERNAME_CHANGE_COOLDOWN_DAYS = 90
export const USERNAME_REGEX = /^[a-z][a-z0-9_]{2,19}$/

export type UsernameFormatError =
  | 'too_short'
  | 'too_long'
  | 'must_start_with_letter'
  | 'invalid_chars'
  | 'no_trailing_underscore'
  | 'no_double_underscore'

/** Trim, strip a single leading `@`, and lowercase. */
export function normalizeUsernameInput(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase()
}

/**
 * Primary server-matched normalized comparison form:
 * lowercase, underscores removed, leet digits mapped:
 * 0->o, 1->l, 3->e, 4->a, 5->s, 7->t
 */
export function normalizeUsername(raw: string): string {
  const cleaned = normalizeUsernameInput(raw).replace(/_/g, '')
  return cleaned
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
}

/**
 * Alternate look-alike comparison form mapping `1` -> `i` instead of `l`:
 * 0->o, 1->i, 3->e, 4->a, 5->s, 7->t
 */
export function normalizeUsernameAltI(raw: string): string {
  const cleaned = normalizeUsernameInput(raw).replace(/_/g, '')
  return cleaned
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
}

/** Validate raw username input against format rules. */
export function validateUsernameFormat(
  raw: string,
): { ok: true; value: string } | { ok: false; reason: UsernameFormatError } {
  const value = normalizeUsernameInput(raw)
  if (value.length < USERNAME_MIN_LENGTH) return { ok: false, reason: 'too_short' }
  if (value.length > USERNAME_MAX_LENGTH) return { ok: false, reason: 'too_long' }
  if (!/^[a-z]/.test(value)) return { ok: false, reason: 'must_start_with_letter' }
  if (!/^[a-z0-9_]+$/.test(value)) return { ok: false, reason: 'invalid_chars' }
  if (value.endsWith('_')) return { ok: false, reason: 'no_trailing_underscore' }
  if (value.includes('__')) return { ok: false, reason: 'no_double_underscore' }
  return { ok: true, value }
}

/** Returns the next eligible timestamp for changing an already-claimed username. */
export function getNextUsernameEligibleAt(
  usernameChangedAt: string | null | undefined,
): Date | null {
  if (!usernameChangedAt) return null
  const ms = Date.parse(usernameChangedAt)
  if (!Number.isFinite(ms)) return null
  return new Date(ms + USERNAME_CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000)
}

/** True if the user may claim (first time) or change their username right now. */
export function isUsernameChangeEligible(
  usernameChangedAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  const next = getNextUsernameEligibleAt(usernameChangedAt)
  if (!next) return true
  return nowMs >= next.getTime()
}
