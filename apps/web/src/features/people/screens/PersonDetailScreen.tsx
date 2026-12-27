import React, { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import {
  ArrowUpDown,
  CheckCircle2,
  Pencil,
  Phone,
  Plus,
  Search,
} from 'lucide-react'
import type { Account, PersonEntry } from '@sanchay/shared'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { calculatePeopleLedger, type LedgerRow } from '../../../domain/people'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { PersonEntryModal } from '../components/PersonEntryModal'
import { SettleUpModal } from '../components/SettleUpModal'
import {
  IouHistoryLegend,
  getIouAmountAriaLabel,
  getIouTxCashCaption,
  getIouTxDefaultTitle,
} from '../components/IouHistoryRow'
import {
  Amount,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Page,
  PageHeader,
  SkeletonCard,
} from '../../../ui'

export default function PersonDetailScreen() {
  const { personId } = useParams<{ personId: string }>()
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, hideBalances, locale } = useSettingsStore()

  const people = useLiveQuery(() => db.people.filter((p) => !p.deletedAt).toArray(), [])
  const entries = useLiveQuery(() => db.personEntries.filter((e) => !e.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const accounts = useLiveQuery(
    () => db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).sortBy('sortOrder'),
    [],
  )

  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest')
  const [searchQuery, setSearchQuery] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false)
  const [editingEntry, setEditingEntry] = useState<PersonEntry | null>(null)
  const [isSettleOpen, setIsSettleOpen] = useState(false)

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    accounts?.forEach((a) => map.set(a.id, a))
    return map
  }, [accounts])

  const ledgerItem = useMemo(() => {
    if (!people || !transactions || !entries || !personId) return undefined
    const summary = calculatePeopleLedger(people, transactions, entries)
    return summary.items.find((i) => i.person.id === personId) ?? null
  }, [people, transactions, entries, personId])

  const visibleRows = useMemo(() => {
    if (!ledgerItem) return []
    const q = searchQuery.trim().toLowerCase()
    const filtered = ledgerItem.timeline.filter((row) => {
      if (dateFrom && row.occurredOn < dateFrom) return false
      if (dateTo && row.occurredOn > dateTo) return false
      if (q) {
        const noteText = (row.note ?? '').toLowerCase()
        const payeeText = row.kind === 'transaction' ? (row.ref.payee ?? '').toLowerCase() : ''
        if (!noteText.includes(q) && !payeeText.includes(q)) return false
      }
      return true
    })
    return sortOrder === 'newest' ? [...filtered].reverse() : filtered
  }, [ledgerItem, searchQuery, dateFrom, dateTo, sortOrder])

  if (ledgerItem === undefined) {
    return (
      <Page width="default" className="space-y-4">
        <SkeletonCard className="h-28" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  if (ledgerItem === null) {
    return (
      <Page width="default" className="space-y-4">
        <PageHeader title={t('people.personNotFoundTitle', 'Person not found')} backTo="/people" />
        <EmptyState
          title={t('people.personNotFoundTitle', 'Person not found')}
          description={t(
            'people.personNotFoundDesc',
            'This contact may have been removed or does not exist.',
          )}
        />
      </Page>
    )
  }

  const statusVariant =
    ledgerItem.netMinor > 0 ? 'success' : ledgerItem.netMinor < 0 ? 'danger' : 'neutral'
  const statusLabel =
    ledgerItem.netMinor > 0
      ? t('people.owesYou', 'Owes you')
      : ledgerItem.netMinor < 0
        ? t('people.youOweShort', 'You owe')
        : t('people.settled', 'Settled')

  const renderDescription = (row: LedgerRow) => {
    if (row.kind === 'entry') {
      return (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-medium text-text break-words">
              {row.note ||
                (row.direction === 'gave'
                  ? t('people.youGave', 'You gave')
                  : t('people.youGot', 'You got'))}
            </span>
            <Badge variant="neutral" size="sm">
              {t('people.noAccountBadge', 'No account')}
            </Badge>
          </div>
          {row.occurredTime && (
            <span className="text-xs text-text-muted tabular-nums">{row.occurredTime}</span>
          )}
        </div>
      )
    }

    const tx = row.ref
    const acc = accountMap.get(tx.accountId)
    const accountName = acc ? acc.name : t('people.linkedAccount', 'Account')
    const cashCaption = getIouTxCashCaption(row, accountName, t)
    const title = row.note || tx.payee?.trim() || getIouTxDefaultTitle(row, t)
    return (
      <Link to={`/transactions/${tx.id}`} className="min-w-0 block hover:underline">
        <span className="text-sm font-medium text-text break-words block">{title}</span>
        <span className="text-xs text-text-muted block truncate">
          {cashCaption}
          {row.occurredTime ? ` · ${row.occurredTime}` : ''}
        </span>
      </Link>
    )
  }

  return (
    <Page width="default" className="space-y-3 sm:space-y-5 pb-20">
      <PageHeader
        title={ledgerItem.person.name}
        subtitle={
          ledgerItem.person.phone ? (
            <span className="inline-flex items-center gap-1">
              <Phone size={12} />
              {ledgerItem.person.phone}
            </span>
          ) : (
            ledgerItem.person.note ?? undefined
          )
        }
        backTo="/people"
        actions={
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={() => {
                setEditingEntry(null)
                setIsEntryModalOpen(true)
              }}
            >
              {t('people.addEntry', 'Add entry')}
            </Button>
            {ledgerItem.netMinor !== 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<CheckCircle2 size={14} />}
                onClick={() => setIsSettleOpen(true)}
              >
                {t('people.settleUp', 'Settle Up')}
              </Button>
            )}
          </div>
        }
      />

      {/* Current balance hero */}
      <Card variant="hero" className="p-4 flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-text-muted">
              {t('people.currentBalance', 'Current Balance')}
            </span>
            <Badge variant={statusVariant} size="sm">
              {statusLabel}
            </Badge>
          </div>
          {ledgerItem.person.phone && (
            <span className="text-xs text-text-muted inline-flex items-center gap-1 sm:hidden">
              <Phone size={11} />
              {ledgerItem.person.phone}
            </span>
          )}
        </div>
        {hideBalances ? (
          <span className="text-xl font-bold text-text">••••••</span>
        ) : (
          <Amount
            minor={ledgerItem.netMinor}
            currency={baseCurrency}
            tone={
              ledgerItem.netMinor > 0
                ? 'income'
                : ledgerItem.netMinor < 0
                  ? 'expense'
                  : 'neutral'
            }
            showSign={ledgerItem.netMinor < 0}
            size="lg"
            className="text-xl sm:text-2xl font-bold tabular-nums whitespace-nowrap"
          />
        )}
      </Card>

      {/* Filters (do NOT affect runningBalanceMinor — always true balance at that row) */}
      <Card className="p-3 sm:p-4 space-y-3 rounded-2xl">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <div className="sm:col-span-2 relative">
            <Input
              aria-label={t('people.searchNotes', 'Search notes')}
              placeholder={t('people.searchNotes', 'Search notes')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftIcon={<Search size={14} />}
            />
          </div>
          <Input
            type="date"
            aria-label={t('people.dateFrom', 'From date')}
            label={t('people.dateFrom', 'From')}
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <Input
            type="date"
            aria-label={t('people.dateTo', 'To date')}
            label={t('people.dateTo', 'To')}
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span>
            {visibleRows.length === 1
              ? t('people.recordCountOne', '{{count}} record', { count: visibleRows.length })
              : t('people.recordCountMany', '{{count}} records', { count: visibleRows.length })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<ArrowUpDown size={13} />}
            onClick={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
          >
            {sortOrder === 'newest'
              ? t('people.sortNewestFirst', 'Newest first')
              : t('people.sortOldestFirst', 'Oldest first')}
          </Button>
        </div>
      </Card>

      {/* Timeline table */}
      {visibleRows.length === 0 ? (
        <EmptyState
          title={t('people.noTimelineRows', 'No entries yet')}
          description={t(
            'people.noTimelineRowsDesc',
            'Add an account-less entry or tag a transaction with this person to build their timeline.',
          )}
        />
      ) : (
        <Card className="p-0 rounded-2xl overflow-hidden">
          <IouHistoryLegend className="px-3 py-2 border-b border-border/50 bg-surface-elevated/40" />
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-elevated border-b border-border/60 text-xs font-semibold text-text-muted">
                  <th className="py-2.5 px-3 whitespace-nowrap">{t('transaction.date', 'Date')}</th>
                  <th className="py-2.5 px-3">{t('people.colDescription', 'Details')}</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-income">
                    {t('people.youGave', 'You gave')}
                  </th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-expense">
                    {t('people.youGot', 'You got')}
                  </th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    {t('people.colBalance', 'Balance')}
                  </th>
                  <th className="py-2.5 px-2 w-9" aria-label={t('common.actions', 'Actions')} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {visibleRows.map((row) => {
                  const gaveMinor = row.deltaMinor > 0 ? row.deltaMinor : 0
                  const gotMinor = row.deltaMinor < 0 ? Math.abs(row.deltaMinor) : 0
                  return (
                    <tr
                      key={`${row.kind}-${row.id}`}
                      data-testid={`timeline-row-${row.id}`}
                      className="hover:bg-surface-overlay/40 transition-colors"
                    >
                      <td className="py-2.5 px-3 text-xs text-text-muted tabular-nums whitespace-nowrap align-top">
                        {row.occurredOn}
                      </td>
                      <td className="py-2.5 px-3 align-top">{renderDescription(row)}</td>
                      <td className="py-2.5 px-2.5 text-right align-top whitespace-nowrap">
                        {gaveMinor > 0 && !hideBalances ? (
                          <span
                            aria-label={getIouAmountAriaLabel(
                              row.deltaMinor,
                              baseCurrency,
                              locale,
                              hideBalances,
                              t,
                            )}
                          >
                            <Amount
                              minor={gaveMinor}
                              currency={baseCurrency}
                              tone="income"
                              showSign={true}
                              hideable={false}
                              className="text-xs sm:text-sm font-bold tabular-nums"
                            />
                          </span>
                        ) : (
                          <span className="text-xs text-text-muted">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right align-top whitespace-nowrap">
                        {gotMinor > 0 && !hideBalances ? (
                          <span
                            aria-label={getIouAmountAriaLabel(
                              row.deltaMinor,
                              baseCurrency,
                              locale,
                              hideBalances,
                              t,
                            )}
                          >
                            <Amount
                              minor={-gotMinor}
                              currency={baseCurrency}
                              tone="expense"
                              showSign={true}
                              hideable={false}
                              className="text-xs sm:text-sm font-bold tabular-nums"
                            />
                          </span>
                        ) : (
                          <span className="text-xs text-text-muted">—</span>
                        )}
                      </td>
                      <td
                        data-testid={`running-balance-${row.id}`}
                        className="py-2.5 px-3 text-right align-top whitespace-nowrap"
                      >
                        {hideBalances ? (
                          <span className="text-xs text-text-muted">••••</span>
                        ) : (
                          <Amount
                            minor={row.runningBalanceMinor}
                            currency={baseCurrency}
                            tone={
                              row.runningBalanceMinor > 0
                                ? 'income'
                                : row.runningBalanceMinor < 0
                                  ? 'expense'
                                  : 'neutral'
                            }
                            showSign={row.runningBalanceMinor < 0}
                            className="text-xs sm:text-sm font-semibold tabular-nums"
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right align-top">
                        {row.kind === 'entry' && (
                          <button
                            type="button"
                            aria-label={t('common.edit', 'Edit')}
                            onClick={() => {
                              setEditingEntry(row.ref)
                              setIsEntryModalOpen(true)
                            }}
                            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay"
                          >
                            <Pencil size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <PersonEntryModal
        isOpen={isEntryModalOpen}
        onClose={() => {
          setIsEntryModalOpen(false)
          setEditingEntry(null)
        }}
        person={ledgerItem.person}
        entry={editingEntry}
        userId={user?.id}
        baseCurrency={baseCurrency}
      />

      <SettleUpModal
        item={isSettleOpen ? ledgerItem : null}
        onClose={() => setIsSettleOpen(false)}
        accounts={accounts ?? []}
        userId={user?.id}
        baseCurrency={baseCurrency}
        locale={locale}
      />
    </Page>
  )
}
