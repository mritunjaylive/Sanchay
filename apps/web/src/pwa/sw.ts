/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

declare let self: ServiceWorkerGlobalScope

// ── Precache app shell (injected by vite-plugin-pwa) ──
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// ── Web Share Target POST handler (stores payload in Cache Storage & redirects) ──
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData()
          const cache = await caches.open('sanchay-share-target')
          const title = String(formData.get('title') ?? '')
          const text = String(formData.get('text') ?? '')
          const sharedUrl = String(formData.get('url') ?? '')

          await cache.put(
            '/__share_payload.json',
            new Response(JSON.stringify({ title, text, url: sharedUrl }), {
              headers: { 'Content-Type': 'application/json' },
            }),
          )

          const file = formData.get('files')
          if (file instanceof File && file.size > 0) {
            await cache.put(
              '/__share_file',
              new Response(file, {
                headers: {
                  'Content-Type': file.type || 'application/octet-stream',
                  'X-Share-Filename': encodeURIComponent(file.name),
                },
              }),
            )
          }
        } catch {
          // Ignore malformed share payloads and still open target route
        }
        return Response.redirect('/share-target?source=sw', 303)
      })(),
    )
  }
})

// ── Navigation fallback (SPA via Workbox precache) ──
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/auth\/callback/],
  }),
)

// ── Runtime cache: lazy-loaded SQLite WASM for backup imports (CacheFirst) ──
registerRoute(
  ({ url }: { url: URL }) => url.pathname.endsWith('/sql-wasm.wasm'),
  new CacheFirst({
    cacheName: 'sanchay-wasm',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 2,
        maxAgeSeconds: 90 * 24 * 60 * 60, // 90 days
      }),
    ],
  }),
)

// ── Never cache Supabase API/RPC responses ──
registerRoute(
  ({ url }: { url: URL }) => url.hostname.includes('supabase'),
  async ({ request }: { request: Request }) => fetch(request),
)

function sanitizeNotificationUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '/'
  try {
    const resolved = new URL(rawUrl, self.location.origin)
    if (resolved.origin !== self.location.origin) return '/'
    return resolved.pathname + resolved.search + resolved.hash
  } catch {
    return '/'
  }
}

// ── Push notification handler ──
self.addEventListener('push', (event) => {
  if (!event.data) return

  let title = 'Sanchay'
  let body = ''
  let rawUrl: unknown = '/'
  let tag: string | undefined

  try {
    const parsed = event.data.json() as {
      title?: unknown
      body?: unknown
      url?: unknown
      tag?: unknown
    }
    if (typeof parsed?.title === 'string' && parsed.title.trim()) {
      title = parsed.title
    }
    if (typeof parsed?.body === 'string') {
      body = parsed.body
    }
    rawUrl = parsed?.url
    if (typeof parsed?.tag === 'string' && parsed.tag.trim()) {
      tag = parsed.tag
    }
  } catch {
    try {
      body = event.data.text()
    } catch {
      body = ''
    }
  }

  const notificationOptions: NotificationOptions = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-72.png',
    data: { url: sanitizeNotificationUrl(rawUrl) },
  }

  if (tag) {
    notificationOptions.tag = tag
  }

  event.waitUntil(
    self.registration.showNotification(title, notificationOptions),
  )
})

// ── Notification click — focus or open the right route ──
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = sanitizeNotificationUrl(
    (event.notification.data as { url?: unknown } | undefined)?.url,
  )

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clients) => {
        const existing = clients.find((c) => {
          try {
            return new URL(c.url).origin === self.location.origin
          } catch {
            return false
          }
        })
        if (existing) {
          await existing.focus()
          if ('navigate' in existing && typeof existing.navigate === 'function') {
            await existing.navigate(targetUrl)
          }
          return existing
        }
        return self.clients.openWindow(targetUrl)
      }),
  )
})

// ── Skip waiting when told to (user-initiated update) ──
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string }).type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

// ── Periodic Background Sync — notify active clients to trigger lightweight sync ──
interface PeriodicSyncEvent extends ExtendableEvent {
  readonly tag: string
}

self.addEventListener('periodicsync', (rawEvent) => {
  const event = rawEvent as PeriodicSyncEvent
  if (event.tag !== 'sanchay-background-sync') return

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'PERIODIC_SYNC_TRIGGER' })
        }
      }),
  )
})
