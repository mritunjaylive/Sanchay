import type { Account } from '@sanchay/shared'
import { useTranslation } from 'react-i18next'
import { formatMoney } from '../../../lib/money'
import type { TransactionBookmark } from '../lib/bookmarks'

interface BookmarkPillsBarProps {
  bookmarks: TransactionBookmark[]
  accounts?: Account[] | undefined
  fallbackCurrency: string
  locale: string
  onSelect: (bookmark: TransactionBookmark) => void
  className?: string | undefined
}

export function BookmarkPillsBar({
  bookmarks,
  accounts,
  fallbackCurrency,
  locale,
  onSelect,
  className,
}: BookmarkPillsBarProps) {
  const { t } = useTranslation()
  if (bookmarks.length === 0) return null

  const topBookmarks = bookmarks.slice(0, 5)

  return (
    <div
      role="region"
      aria-label={t('transactions.bookmarks', 'Bookmarks')}
      className={
        className ??
        'flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
      }
    >
      {topBookmarks.map((bm) => {
        const bmAccount = bm.accountId ? accounts?.find((a) => a.id === bm.accountId) : undefined
        const bmCurrency = bmAccount?.currency ?? fallbackCurrency
        const amountLabel =
          bm.amountMinor > 0 ? ` ${formatMoney(bm.amountMinor, bmCurrency, locale)}` : ''

        return (
          <button
            key={bm.id}
            type="button"
            onClick={() => onSelect(bm)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-surface-overlay/70 px-2.5 py-1 text-xs font-medium text-text transition-colors hover:border-amber-500/50 hover:bg-amber-500/10"
          >
            <span className="text-amber-500" aria-hidden="true">
              ★
            </span>
            <span>{`${bm.label}${amountLabel}`}</span>
          </button>
        )
      })}
    </div>
  )
}
