import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CardSkeleton } from '../../../ui/Skeleton'
import { setPendingShare } from '../../../lib/shareHandoff'

const SHARE_CACHE_NAME = 'sanchay-share-target'

export default function ShareTargetScreen() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  useEffect(() => {
    let active = true

    async function processShare() {
      let sharedText = [
        searchParams.get('title'),
        searchParams.get('text'),
        searchParams.get('url'),
      ]
        .filter(Boolean)
        .join(' ')
        .trim()
      let sharedFile: File | undefined

      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(SHARE_CACHE_NAME)
          const metaRes = await cache.match('/__share_payload.json')
          if (metaRes) {
            const meta = (await metaRes.json()) as {
              title?: string
              text?: string
              url?: string
            }
            const combined = [meta.title, meta.text, meta.url].filter(Boolean).join(' ').trim()
            if (combined) sharedText = combined
            await cache.delete('/__share_payload.json')
          }

          const fileRes = await cache.match('/__share_file')
          if (fileRes) {
            const filename = decodeURIComponent(
              fileRes.headers.get('X-Share-Filename') || 'shared-file',
            )
            const contentType = fileRes.headers.get('Content-Type') || 'application/octet-stream'
            const blob = await fileRes.blob()
            sharedFile = new File([blob], filename, { type: contentType })
            await cache.delete('/__share_file')
          }
        } catch {
          // CacheStorage unavailable or empty
        }
      }

      if (!active) return

      if (sharedFile) {
        const lower = sharedFile.name.toLowerCase()
        const isDataImportFile =
          lower.endsWith('.csv') ||
          lower.endsWith('.mmbak') ||
          lower.endsWith('.sqlite') ||
          lower.endsWith('.db') ||
          lower.endsWith('.enc') ||
          lower.endsWith('.sanchay.enc')

        setPendingShare({ file: sharedFile, ...(sharedText ? { text: sharedText } : {}) })
        navigate(isDataImportFile ? '/import?shared=1' : '/transactions/new?shared=1', {
          replace: true,
        })
        return
      }

      if (sharedText) {
        setPendingShare({ text: sharedText })
        navigate('/transactions/new?shared=1', { replace: true })
        return
      }

      navigate('/', { replace: true })
    }

    void processShare()
    return () => {
      active = false
    }
  }, [navigate, searchParams])

  return (
    <div className="p-6 max-w-xl mx-auto">
      <CardSkeleton className="h-36" />
    </div>
  )
}
