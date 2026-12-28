import { describe, expect, it } from 'vitest'
import {
  getNextUsernameEligibleAt,
  isUsernameChangeEligible,
  normalizeUsername,
  normalizeUsernameAltI,
  normalizeUsernameInput,
  validateUsernameFormat,
} from '../username.js'

describe('username helpers', () => {
  it('normalizes input by trimming, stripping leading @, and lowercasing', () => {
    expect(normalizeUsernameInput('  @Raj_Kumar99 ')).toBe('raj_kumar99')
    expect(normalizeUsernameInput('Alice')).toBe('alice')
  })

  it('validates allowed format rules strictly', () => {
    expect(validateUsernameFormat('raj_01')).toEqual({ ok: true, value: 'raj_01' })
    expect(validateUsernameFormat('abc')).toEqual({ ok: true, value: 'abc' })
    expect(validateUsernameFormat('a'.repeat(20))).toEqual({ ok: true, value: 'a'.repeat(20) })

    expect(validateUsernameFormat('ab')).toEqual({ ok: false, reason: 'too_short' })
    expect(validateUsernameFormat('a'.repeat(21))).toEqual({ ok: false, reason: 'too_long' })
    expect(validateUsernameFormat('9raj')).toEqual({ ok: false, reason: 'must_start_with_letter' })
    expect(validateUsernameFormat('_raj')).toEqual({ ok: false, reason: 'must_start_with_letter' })
    expect(validateUsernameFormat('raj_')).toEqual({ ok: false, reason: 'no_trailing_underscore' })
    expect(validateUsernameFormat('raj__k')).toEqual({ ok: false, reason: 'no_double_underscore' })
    expect(validateUsernameFormat('raj-k')).toEqual({ ok: false, reason: 'invalid_chars' })
    expect(validateUsernameFormat('raj.k')).toEqual({ ok: false, reason: 'invalid_chars' })
  })

  it('applies leet and underscore normalization including 1->l and 1->i', () => {
    expect(normalizeUsername('adm_1n')).toBe('admln')
    expect(normalizeUsernameAltI('adm_1n')).toBe('admin')
    expect(normalizeUsername('54nch4y_734m')).toBe('sanchayteam')
    expect(normalizeUsername('0ff1c14l')).toBe('offlclal')
    expect(normalizeUsernameAltI('0ff1c14l')).toBe('official')
  })

  it('computes 90-day cooldown eligibility', () => {
    expect(isUsernameChangeEligible(null)).toBe(true)
    expect(getNextUsernameEligibleAt(null)).toBeNull()

    const changedAt = '2026-01-01T00:00:00.000Z'
    const next = getNextUsernameEligibleAt(changedAt)!
    expect(next.toISOString()).toBe('2026-04-01T00:00:00.000Z')
    expect(isUsernameChangeEligible(changedAt, Date.parse('2026-03-31T23:59:59.000Z'))).toBe(false)
    expect(isUsernameChangeEligible(changedAt, Date.parse('2026-04-01T00:00:00.000Z'))).toBe(true)
  })
})
