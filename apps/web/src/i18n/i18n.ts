import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import enCore from './locales/en/core.json'

export const LOCALE_CHUNK_NAMES = [
  'core',
  'transactions',
  'accounts',
  'planning',
  'reports',
  'settings',
] as const

export type LocaleChunkName = (typeof LOCALE_CHUNK_NAMES)[number]
export type SupportedLocale = 'en' | 'hi'

type LocaleResource = Record<string, unknown>
export type LocaleChunkLoader = (
  lang: SupportedLocale,
  chunk: LocaleChunkName,
) => Promise<LocaleResource>

const VALID_CHUNKS = new Set<string>(LOCALE_CHUNK_NAMES)

const defaultChunkLoader: LocaleChunkLoader = async (lang, chunk) => {
  if (lang === 'en') {
    switch (chunk) {
      case 'core':
        return deepMerge({}, enCore as unknown as LocaleResource)
      case 'transactions':
        return ((await import('./locales/en/transactions.json')).default ?? {}) as LocaleResource
      case 'accounts':
        return ((await import('./locales/en/accounts.json')).default ?? {}) as LocaleResource
      case 'planning':
        return ((await import('./locales/en/planning.json')).default ?? {}) as LocaleResource
      case 'reports':
        return ((await import('./locales/en/reports.json')).default ?? {}) as LocaleResource
      case 'settings':
        return ((await import('./locales/en/settings.json')).default ?? {}) as LocaleResource
    }
  } else {
    switch (chunk) {
      case 'core':
        return ((await import('./locales/hi/core.json')).default ?? {}) as LocaleResource
      case 'transactions':
        return ((await import('./locales/hi/transactions.json')).default ?? {}) as LocaleResource
      case 'accounts':
        return ((await import('./locales/hi/accounts.json')).default ?? {}) as LocaleResource
      case 'planning':
        return ((await import('./locales/hi/planning.json')).default ?? {}) as LocaleResource
      case 'reports':
        return ((await import('./locales/hi/reports.json')).default ?? {}) as LocaleResource
      case 'settings':
        return ((await import('./locales/hi/settings.json')).default ?? {}) as LocaleResource
    }
  }
}

const loadedChunks: Record<SupportedLocale, Set<LocaleChunkName>> = {
  en: new Set<LocaleChunkName>(['core']),
  hi: new Set<LocaleChunkName>(),
}
const activeChunks = new Set<LocaleChunkName>(['core'])
const inFlightLoads = new Map<string, Promise<boolean>>()

function normalizeLocale(lng: string | undefined | null): SupportedLocale {
  return (lng ?? '').startsWith('hi') ? 'hi' : 'en'
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function deepMerge(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
): Record<string, unknown> {
  for (const [k, v] of Object.entries(source)) {
    const existing = target[k]
    if (isPlainObject(existing) && isPlainObject(v)) {
      deepMerge(existing, v)
    } else {
      target[k] = isPlainObject(v) ? deepMerge({}, v) : v
    }
  }
  return target
}

const updateHtmlLang = (lng: string) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalizeLocale(lng)
  }
}

export interface EnsureLocaleChunksOptions {
  language?: string
  loader?: LocaleChunkLoader
}

/**
 * Ensures one or more split locale chunks are loaded and merged into i18next's
 * default `translation` namespace for the active (or specified) language.
 *
 * - Unknown chunk names are ignored cleanly (returns `false`, never throws).
 * - Failed loads are NOT cached so subsequent navigation retries cleanly.
 * - If a Hindi chunk fails to load, falls back to loading the English chunk
 *   so users never see raw translation keys.
 */
export async function ensureLocaleChunks(
  chunks: ReadonlyArray<LocaleChunkName | string>,
  options: EnsureLocaleChunksOptions = {},
): Promise<boolean> {
  const lang = normalizeLocale(options.language ?? i18n.resolvedLanguage ?? i18n.language)
  const loader = options.loader ?? defaultChunkLoader
  const useCache = !options.loader

  let allOk = true

  const tasks = chunks.map(async (rawChunk) => {
    if (!VALID_CHUNKS.has(rawChunk)) {
      console.warn(`[i18n] Unknown locale chunk requested: "${rawChunk}"`)
      allOk = false
      return
    }
    const chunk = rawChunk as LocaleChunkName
    activeChunks.add(chunk)

    if (useCache && loadedChunks[lang].has(chunk)) return

    const cacheKey = `${lang}:${chunk}`
    if (useCache) {
      const existing = inFlightLoads.get(cacheKey)
      if (existing) {
        const ok = await existing
        if (!ok) allOk = false
        return
      }
    }

    const loadPromise = (async (): Promise<boolean> => {
      try {
        const bundle = await loader(lang, chunk)
        i18n.addResourceBundle(lang, 'translation', bundle, true, true)
        if (useCache) loadedChunks[lang].add(chunk)
        return true
      } catch (err) {
        console.warn(`[i18n] Failed to load locale chunk "${lang}/${chunk}":`, err)
        if (lang !== 'en') {
          try {
            const fallbackBundle = await loader('en', chunk)
            i18n.addResourceBundle('en', 'translation', fallbackBundle, true, true)
            if (useCache) loadedChunks.en.add(chunk)
          } catch (fbErr) {
            console.warn(`[i18n] Failed to load fallback chunk "en/${chunk}":`, fbErr)
          }
        }
        return false
      } finally {
        if (useCache) inFlightLoads.delete(cacheKey)
      }
    })()

    if (useCache) inFlightLoads.set(cacheKey, loadPromise)
    const ok = await loadPromise
    if (!ok) allOk = false
  })

  await Promise.all(tasks)
  return allOk
}

/**
 * Switches the app language after preloading all currently active chunks for
 * the target language so components never flash English or raw keys.
 */
export async function switchAppLanguage(lang: SupportedLocale): Promise<void> {
  await ensureLocaleChunks([...activeChunks], { language: lang })
  await i18n.changeLanguage(lang)
  try {
    localStorage.setItem('i18nextLng', lang)
  } catch {
    // Ignore localStorage failures
  }
}

/**
 * Preloads the `core` chunk for the detected initial language when it isn't
 * already bundled (i.e., Hindi). Resolves immediately for English.
 */
export async function readyForInitialLanguage(): Promise<void> {
  const lang = normalizeLocale(i18n.resolvedLanguage ?? i18n.language)
  if (lang === 'en') return
  await ensureLocaleChunks([...activeChunks], { language: lang })
}

/** Test-only helper to inspect or reset active/loaded chunk state. */
export function _resetLocaleChunkStateForTests(): void {
  loadedChunks.en = new Set<LocaleChunkName>(['core'])
  loadedChunks.hi = new Set<LocaleChunkName>()
  activeChunks.clear()
  activeChunks.add('core')
  inFlightLoads.clear()
}

const lazyLocaleBackend = {
  type: 'backend' as const,
  read(
    language: string,
    _namespace: string,
    callback: (err: unknown, res: Record<string, unknown> | null) => void,
  ) {
    const lang = normalizeLocale(language)
    const chunksToLoad = [...activeChunks]
    Promise.all(chunksToLoad.map((chunk) => defaultChunkLoader(lang, chunk)))
      .then((bundles) => {
        const merged: Record<string, unknown> = {}
        for (const bundle of bundles) deepMerge(merged, bundle)
        for (const chunk of chunksToLoad) loadedChunks[lang].add(chunk)
        callback(null, merged)
      })
      .catch((err) => {
        console.warn(`[i18n] Failed to load locale "${lang}" via backend:`, err)
        callback(err, null)
      })
  },
}

void i18n
  .use(LanguageDetector)
  .use(lazyLocaleBackend)
  .use(initReactI18next)
  .init({
    fallbackLng: 'en',
    supportedLngs: ['en', 'hi'],
    defaultNS: 'translation',
    partialBundledLanguages: true,
    resources: {
      en: { translation: deepMerge({}, enCore as unknown as LocaleResource) },
    },
    interpolation: {
      escapeValue: false, // React handles XSS
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'i18nextLng',
    },
  })

updateHtmlLang(i18n.resolvedLanguage || i18n.language || 'en')

i18n.on('languageChanged', (lng) => {
  updateHtmlLang(lng)
  const lang = normalizeLocale(lng)
  const missing = [...activeChunks].filter((chunk) => !loadedChunks[lang].has(chunk))
  if (missing.length > 0) {
    void ensureLocaleChunks(missing, { language: lang })
  }
})

export default i18n
