import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n, {
  LOCALE_CHUNK_NAMES,
  _resetLocaleChunkStateForTests,
  ensureLocaleChunks,
  switchAppLanguage,
  type LocaleChunkLoader,
} from '../i18n'
import enCore from '../locales/en/core.json'
import hiCore from '../locales/hi/core.json'
import enTx from '../locales/en/transactions.json'
import hiTx from '../locales/hi/transactions.json'
import enAcc from '../locales/en/accounts.json'
import hiAcc from '../locales/hi/accounts.json'
import enPlan from '../locales/en/planning.json'
import hiPlan from '../locales/hi/planning.json'
import enRep from '../locales/en/reports.json'
import hiRep from '../locales/hi/reports.json'
import enSet from '../locales/en/settings.json'
import hiSet from '../locales/hi/settings.json'

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full))
    } else {
      keys.push(full)
    }
  }
  return keys
}

describe('split i18n locale chunks', () => {
  beforeEach(async () => {
    _resetLocaleChunkStateForTests()
    await i18n.changeLanguage('en')
  })

  it('keeps en and hi chunks in exact key parity with zero duplicates across chunks', () => {
    const pairs: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
      ['core', enCore, hiCore],
      ['transactions', enTx, hiTx],
      ['accounts', enAcc, hiAcc],
      ['planning', enPlan, hiPlan],
      ['reports', enRep, hiRep],
      ['settings', enSet, hiSet],
    ]

    expect(pairs.map(([name]) => name)).toEqual([...LOCALE_CHUNK_NAMES])

    const seenEn = new Set<string>()
    const seenHi = new Set<string>()
    for (const [name, enObj, hiObj] of pairs) {
      const enKeys = flattenKeys(enObj).sort()
      const hiKeys = flattenKeys(hiObj).sort()
      expect(enKeys, `Key mismatch in chunk "${name}"`).toEqual(hiKeys)

      for (const k of enKeys) {
        expect(seenEn.has(k), `Duplicate en key "${k}"`).toBe(false)
        seenEn.add(k)
      }
      for (const k of hiKeys) {
        expect(seenHi.has(k), `Duplicate hi key "${k}"`).toBe(false)
        seenHi.add(k)
      }
    }
  })

  it('includes shell, Home, sign-in, and app lock keys directly in core', () => {
    const coreKeys = new Set(flattenKeys(enCore))
    const required = [
      'nav.daily',
      'nav.home',
      'nav.settings',
      'home.safeToSpend',
      'auth.signIn',
      'auth.signOut',
      'settings.hideBalances',
      'settings.showBalances',
      'settings.lock5Minutes',
      'settings.lockOnRestart',
      'transactions.addTransaction',
    ]
    for (const key of required) {
      expect(coreKeys.has(key), `Missing startup key in core.json: ${key}`).toBe(true)
    }
  })

  it('returns false without throwing for unknown chunk names', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ok = await ensureLocaleChunks(['nonexistent_chunk'])
    expect(ok).toBe(false)
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('falls back to English on Hindi chunk load failure and retries cleanly on next call', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let shouldFailHi = true
    const loader: LocaleChunkLoader = async (lang, chunk) => {
      if (lang === 'hi' && chunk === 'planning' && shouldFailHi) {
        throw new Error('simulated chunk load error')
      }
      if (lang === 'hi' && chunk === 'planning') {
        return { testFallbackKey: { label: 'परीक्षण बिल' } }
      }
      if (lang === 'en' && chunk === 'planning') {
        return { testFallbackKey: { label: 'Test Bill' } }
      }
      return {}
    }

    // First attempt fails for Hindi, falls back to English without throwing
    const ok1 = await ensureLocaleChunks(['planning'], { language: 'hi', loader })
    expect(ok1).toBe(false)
    expect(i18n.t('testFallbackKey.label', { lng: 'hi' })).toBe('Test Bill')

    // Second attempt succeeds (failure was NOT cached)
    shouldFailHi = false
    const ok2 = await ensureLocaleChunks(['planning'], { language: 'hi', loader })
    expect(ok2).toBe(true)
    expect(i18n.t('testFallbackKey.label', { lng: 'hi' })).toBe('परीक्षण बिल')

    warnSpy.mockRestore()
  })

  it('handles failed English chunk load gracefully without throwing', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const loader: LocaleChunkLoader = async () => {
      throw new Error('offline failure')
    }

    const ok = await ensureLocaleChunks(['reports'], { language: 'en', loader })
    expect(ok).toBe(false)
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('preloads active Hindi chunks when switching language via switchAppLanguage', async () => {
    await ensureLocaleChunks(['planning'])
    await switchAppLanguage('hi')
    expect(i18n.resolvedLanguage?.startsWith('hi')).toBe(true)
    expect(i18n.t('bills.tabDetected')).toBe('पहचाने गए')
    expect(i18n.t('nav.home')).toBe('होम')
  })
})
