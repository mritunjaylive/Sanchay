import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './app/App'
import './index.css'
import './i18n/i18n'
import { isNativePlatform } from './lib/platform'
import { requestPersistentStorage } from './lib/storage'
import { PERF_ENABLED, perfMark } from './lib/perfMarks'
import { installPerfDbInstrumentation } from './lib/perfDbMonitor'

perfMark('sanchay:app-start')
if (PERF_ENABLED) {
  installPerfDbInstrumentation()
}

// Register service worker on web/PWA only (never inside Capacitor WebView)
if (!isNativePlatform()) {
  void import('./pwa/register').then(({ registerSW }) => registerSW())
}
void requestPersistentStorage()

import { db } from './db/db'

if (
  typeof window !== 'undefined' &&
  (import.meta.env.DEV || import.meta.env.VITE_EXPOSE_E2E_DB === '1')
) {
  ;(window as unknown as { __SANCHAY_DB__: typeof db }).__SANCHAY_DB__ = db
}

if (import.meta.env.DEV || import.meta.env.VITE_ENABLE_PERF_SEED === '1') {
  void import('./lib/perfSeed').then(({ installPerfSeedGlobal }) => installPerfSeedGlobal())
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('Root element not found')

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
