import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import en from './locales/en.json'

const updateHtmlLang = (lng: string) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng.startsWith('hi') ? 'hi' : 'en'
  }
}

const lazyLocaleBackend = {
  type: 'backend' as const,
  read(
    language: string,
    _namespace: string,
    callback: (err: unknown, res: Record<string, unknown> | null) => void,
  ) {
    if (language.startsWith('hi')) {
      import('./locales/hi.json')
        .then((m) => callback(null, (m.default ?? m) as Record<string, unknown>))
        .catch((err) => callback(err, null))
    } else {
      callback(null, en as unknown as Record<string, unknown>)
    }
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
      en: { translation: en },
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

// Set initial document language
updateHtmlLang(i18n.resolvedLanguage || i18n.language || 'en')

// Listen to language change events
i18n.on('languageChanged', (lng) => {
  updateHtmlLang(lng)
})

export default i18n
