import { registerSW as vitePWARegister } from 'virtual:pwa-register'
import { supportsServiceWorker } from '../lib/platform'

let updateSW: (() => Promise<void>) | undefined

const PERIODIC_SYNC_TAG = 'sanchay-background-sync'
const PERIODIC_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000

async function registerPeriodicBackgroundSync(
  registration: ServiceWorkerRegistration,
): Promise<void> {
  const regWithSync = registration as ServiceWorkerRegistration & {
    periodicSync?: {
      register: (tag: string, options: { minInterval: number }) => Promise<void>
    }
  }
  if (!regWithSync.periodicSync) return

  try {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'periodic-background-sync' as PermissionName,
      })
      if (status.state !== 'granted') return
    }
    await regWithSync.periodicSync.register(PERIODIC_SYNC_TAG, {
      minInterval: PERIODIC_SYNC_INTERVAL_MS,
    })
  } catch {
    // Browser / platform does not permit periodic background sync
  }
}

/**
 * Register the service worker with user-action update flow.
 * Never force-reloads mid-session.
 */
export function registerSW(): void {
  if (!supportsServiceWorker()) return
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if ((event.data as { type?: string } | undefined)?.type === 'PERIODIC_SYNC_TRIGGER') {
          void import('../features/sync/services/syncEngine').then(({ syncEngine }) => {
            syncEngine.triggerSync()
          })
        }
      })
    }

    updateSW = vitePWARegister({
      onNeedRefresh() {
        window.dispatchEvent(new CustomEvent('sw:update-available'))
      },
      onOfflineReady() {
        window.dispatchEvent(new CustomEvent('sw:offline-ready'))
      },
      onRegistered(r) {
        if (r) {
          void registerPeriodicBackgroundSync(r)
          setInterval(
            () => {
              void r.update()
            },
            60 * 60 * 1000,
          )
        }
      },
    })
  } catch (err) {
    console.warn('Service worker registration deferred:', err)
  }
}

/** Call when user taps "Update" in the update toast */
export async function applyUpdate(): Promise<void> {
  await updateSW?.()
}
