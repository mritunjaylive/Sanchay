import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './app/App'
import '@fontsource/noto-sans-devanagari/devanagari-400.css'
import '@fontsource/noto-sans-devanagari/devanagari-500.css'
import '@fontsource/noto-sans-devanagari/devanagari-600.css'
import '@fontsource/noto-sans-devanagari/devanagari-700.css'
import './index.css'
import './i18n/i18n'
import { registerSW } from './pwa/register'
import { requestPersistentStorage } from './lib/storage'

// Register service worker (update-on-user-action strategy)
registerSW()
void requestPersistentStorage()

import { db } from './db/db'

if (
  typeof window !== 'undefined' &&
  (import.meta.env.DEV || import.meta.env.VITE_EXPOSE_E2E_DB === '1')
) {
  ;(window as unknown as { __SANCHAY_DB__: typeof db }).__SANCHAY_DB__ = db
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('Root element not found')

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
