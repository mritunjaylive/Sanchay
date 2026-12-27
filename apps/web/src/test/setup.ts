import 'fake-indexeddb/auto'
import '@testing-library/jest-dom'
import i18n from '../i18n/i18n'
import enTx from '../i18n/locales/en/transactions.json'
import enAcc from '../i18n/locales/en/accounts.json'
import enPlan from '../i18n/locales/en/planning.json'
import enRep from '../i18n/locales/en/reports.json'
import enSet from '../i18n/locales/en/settings.json'

// Load all English screen chunks synchronously in unit tests so components
// rendered outside router.tsx (without lazyWithLocale) have full translations.
for (const bundle of [enTx, enAcc, enPlan, enRep, enSet]) {
  i18n.addResourceBundle('en', 'translation', bundle, true, true)
}

// Mock matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

// Mock BroadcastChannel if not available
if (typeof BroadcastChannel === 'undefined') {
  class MockBroadcastChannel {
    name: string
    onmessage: ((event: MessageEvent) => void) | null = null
    constructor(name: string) {
      this.name = name
    }
    postMessage() {}
    close() {}
  }
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    value: MockBroadcastChannel,
    writable: true,
  })
}

// Mock navigator.storage
if (!navigator.storage) {
  Object.defineProperty(navigator, 'storage', {
    value: {
      persist: async () => true,
      persisted: async () => true,
      estimate: async () => ({ usage: 1024, quota: 1048576 }),
    },
  })
}
