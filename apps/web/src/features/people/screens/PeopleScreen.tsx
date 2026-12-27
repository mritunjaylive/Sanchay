import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { personRepo } from '../../../db/repositories/personRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { calculatePeopleLedger, type PersonLedgerItem } from '../../../domain/people'
import { PersonEntryModal } from '../components/PersonEntryModal'
import { SettleUpModal } from '../components/SettleUpModal'
import {
  Page,
  PageHeader,
  Card,
  Amount,
  Button,
  Input,
  Modal,
  Badge,
  EmptyState,
  SkeletonCard,
  confirmDialog,
  toast,
} from '../../../ui'
import { TransactionRow, useReceiptTransactionIds } from '../../transactions'
import {
  Users,
  Plus,
  CheckCircle2,
  Pencil,
  Trash2,
  ChevronDown,
  MoreVertical,
  Phone,
  NotebookPen,
} from 'lucide-react'
import type { Account, Category, Person, PersonEntry } from '@sanchay/shared'

export default function PeopleScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, hideBalances, locale } = useSettingsStore()

  const people = useLiveQuery(() => db.people.filter((p) => !p.deletedAt).sortBy('name'), [])
  const entries = useLiveQuery(() => db.personEntries.filter((e) => !e.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const receiptTxIds = useReceiptTransactionIds()
  const accounts = useLiveQuery(
    () => db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).sortBy('sortOrder'),
    [],
  )
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const openMenuRef = useRef<HTMLDivElement>(null)
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false)

  useEffect(() => {
    if (!openMenuId) return
    const onPointerDown = (e: MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openMenuId])
  const [editingPerson, setEditingPerson] = useState<Person | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [phoneInput, setPhoneInput] = useState('')
  const [noteInput, setNoteInput] = useState('')

  const [settlingItem, setSettlingItem] = useState<PersonLedgerItem | null>(null)
  const [entryPerson, setEntryPerson] = useState<Person | null>(null)
  const [editingEntry, setEditingEntry] = useState<PersonEntry | null>(null)

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    accounts?.forEach((a) => map.set(a.id, a))
    return map
  }, [accounts])

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  const summary = useMemo(() => {
    if (!people || !transactions || !entries) return null
    return calculatePeopleLedger(people, transactions, entries)
  }, [people, transactions, entries])

  if (!summary) {
    return (
      <Page width="default" className="space-y-6">
        <SkeletonCard className="h-32" />
        <SkeletonCard className="h-48" />
      </Page>
    )
  }

  const openAddModal = () => {
    setEditingPerson(null)
    setNameInput('')
    setPhoneInput('')
    setNoteInput('')
    setIsPersonModalOpen(true)
  }

  const openEditModal = (person: Person) => {
    setEditingPerson(person)
    setNameInput(person.name)
    setPhoneInput(person.phone ?? '')
    setNoteInput(person.note ?? '')
    setIsPersonModalOpen(true)
  }

  const handleSavePerson = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nameInput.trim() || !user?.id) return

    if (editingPerson) {
      await personRepo.update(editingPerson.id, {
        name: nameInput.trim(),
        phone: phoneInput.trim() || null,
        note: noteInput.trim() || null,
      })
      toast.success(t('people.updated', 'Contact updated'))
    } else {
      await personRepo.create({
        userId: user.id,
        name: nameInput.trim(),
        phone: phoneInput.trim() || null,
        note: noteInput.trim() || null,
      })
      toast.success(t('people.created', 'Person added'))
    }
    setIsPersonModalOpen(false)
  }

  const handleDeletePerson = async (person: Person) => {
    const ok = await confirmDialog({
      title: t('people.deleteTitle', 'Remove Person'),
      message: t('people.deleteConfirm', {
        name: person.name,
        defaultValue: `Remove ${person.name} from your IOU ledger? Linked transactions will remain.`,
      }),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (ok) {
      await personRepo.delete(person.id)
    }
  }

  return (
    <Page width="default" className="space-y-3 sm:space-y-5 pb-20">
      <PageHeader
        title={t('people.title', 'People & IOU Ledger')}
        subtitle={t(
          'people.subtitle',
          'Track money lent to or borrowed from friends & contacts separately from your budgets',
        )}
        hideSubtitleOnMobile
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus size={15} />} onClick={openAddModal}>
            {t('people.addPerson', 'Add Person')}
          </Button>
        }
      />

      {/* Aggregate KPI Cards (hidden when no contacts yet) */}
      {summary.items.length > 0 && (
        <div className="space-y-2.5 stagger-in">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <Card variant="hero" className="p-3 space-y-1 overflow-hidden">
              <span className="text-xs font-semibold text-text-muted block truncate">
                {t('people.owedToYou', 'Owed to You')}
              </span>
              {hideBalances ? (
                <span className="text-lg font-bold text-text block">••••••</span>
              ) : (
                <Amount
                  minor={summary.totalOwedToYouMinor}
                  currency={baseCurrency}
                  tone="income"
                  showSign={false}
                  size="lg"
                  className="text-lg sm:text-xl font-bold block tabular-nums whitespace-nowrap"
                />
              )}
            </Card>
            <Card variant="hero" className="p-3 space-y-1 overflow-hidden">
              <span className="text-xs font-semibold text-text-muted block truncate">
                {t('people.youOwe', 'You Owe')}
              </span>
              {hideBalances ? (
                <span className="text-lg font-bold text-text block">••••••</span>
              ) : (
                <Amount
                  minor={summary.totalYouOweMinor}
                  currency={baseCurrency}
                  tone={summary.totalYouOweMinor > 0 ? 'expense' : 'neutral'}
                  showSign={false}
                  size="lg"
                  className="text-lg sm:text-xl font-bold block tabular-nums whitespace-nowrap"
                />
              )}
            </Card>
          </div>
          <Card variant="hero" className="p-3 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-text-muted">
              {t('people.netBalance', 'Net IOU Balance')}
            </span>
            {hideBalances ? (
              <span className="text-base font-bold text-text">••••••</span>
            ) : (
              <Amount
                minor={summary.netBalanceMinor}
                currency={baseCurrency}
                tone={
                  summary.netBalanceMinor > 0
                    ? 'income'
                    : summary.netBalanceMinor < 0
                      ? 'expense'
                      : 'neutral'
                }
                showSign={true}
                size="lg"
                className="text-lg sm:text-xl font-bold tabular-nums whitespace-nowrap"
              />
            )}
          </Card>
        </div>
      )}

      {/* People Ledger List */}
      {summary.items.length === 0 ? (
        <EmptyState
          icon={<Users size={24} />}
          title={t('people.emptyTitle', 'No contacts in your IOU ledger yet')}
          description={t(
            'people.emptyDesc',
            'Add a friend or colleague, then record account-less entries or tag lent/borrowed transactions.',
          )}
        />
      ) : (
        <div className="space-y-3 stagger-in">
          {summary.items.map((item) => {
            const isExpanded = expandedId === item.person.id
            const statusVariant =
              item.netMinor > 0 ? 'success' : item.netMinor < 0 ? 'danger' : 'neutral'
            const statusLabel =
              item.netMinor > 0
                ? t('people.owesYou', 'Owes you')
                : item.netMinor < 0
                  ? t('people.youOweShort', 'You owe')
                  : t('people.settled', 'Settled')
            const totalRecords = item.txCount + item.entryCount
            const displayRows = [...item.timeline].reverse()
            const isMenuOpen = openMenuId === item.person.id

            return (
              <Card key={item.person.id} className="p-0 rounded-2xl overflow-visible">
                <div className="p-3.5 sm:p-4 space-y-2.5">
                  {/* Name row: avatar + name/status on left, net amount + ⋮ menu + chevron on right */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : item.person.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setExpandedId(isExpanded ? null : item.person.id)
                      }
                    }}
                    className="flex items-start gap-2.5 sm:gap-3 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl"
                  >
                    <Link
                      to={`/people/${item.person.id}`}
                      aria-label={item.person.name}
                      onClick={(e) => e.stopPropagation()}
                      className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold text-sm flex items-center justify-center shrink-0 hover:bg-primary/20 transition-colors mt-0.5"
                    >
                      {item.person.name.charAt(0).toUpperCase()}
                    </Link>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <Link
                          to={`/people/${item.person.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-bold text-[15px] text-text truncate hover:underline min-w-0"
                        >
                          {item.person.name}
                        </Link>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {!hideBalances && (
                            <Amount
                              minor={Math.abs(item.netMinor)}
                              currency={baseCurrency}
                              tone={
                                item.netMinor > 0
                                  ? 'income'
                                  : item.netMinor < 0
                                    ? 'expense'
                                    : 'neutral'
                              }
                              showSign={false}
                              className="font-bold text-sm tabular-nums whitespace-nowrap mr-0.5"
                            />
                          )}
                          <div
                            className="relative"
                            ref={isMenuOpen ? openMenuRef : undefined}
                          >
                            <button
                              type="button"
                              aria-label={t('people.moreActions', 'More actions')}
                              aria-haspopup="menu"
                              aria-expanded={isMenuOpen}
                              onClick={(e) => {
                                e.stopPropagation()
                                setOpenMenuId(isMenuOpen ? null : item.person.id)
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="min-h-[44px] min-w-[36px] -my-2 inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
                            >
                              <MoreVertical size={16} aria-hidden="true" />
                            </button>
                            {isMenuOpen && (
                              <div
                                role="menu"
                                className="absolute right-0 mt-1 w-36 rounded-xl bg-surface-elevated border border-border shadow-xl z-30 p-1"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setOpenMenuId(null)
                                    openEditModal(item.person)
                                  }}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  className="w-full flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium text-text hover:bg-surface-overlay transition-colors text-left"
                                >
                                  <Pencil size={14} className="text-text-muted shrink-0" />
                                  <span>{t('common.edit', 'Edit')}</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setOpenMenuId(null)
                                    void handleDeletePerson(item.person)
                                  }}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  className="w-full flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium text-danger hover:bg-danger/10 transition-colors text-left"
                                >
                                  <Trash2 size={14} className="shrink-0" />
                                  <span>{t('common.delete', 'Delete')}</span>
                                </button>
                              </div>
                            )}
                          </div>
                          <span
                            aria-hidden="true"
                            className="min-h-[44px] min-w-[24px] -my-2 inline-flex items-center justify-center text-text-muted"
                          >
                            <ChevronDown
                              size={16}
                              className={isExpanded ? 'rotate-180 transition-transform' : 'transition-transform'}
                            />
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-text-muted">
                        <Badge variant={statusVariant} size="sm">
                          {statusLabel}
                        </Badge>
                        <span>
                          {totalRecords === 1
                            ? t('people.entryCountOne', '{{count}} entry', { count: totalRecords })
                            : t('people.entryCountMany', '{{count}} entries', { count: totalRecords })}
                        </span>
                        {item.person.phone && (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Phone size={10} aria-hidden="true" />
                            {item.person.phone}
                          </span>
                        )}
                      </div>
                      {item.person.note && (
                        <p className="text-xs text-text-muted mt-0.5 truncate">
                          {item.person.note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Single action row: Add entry + Settle Up (Add entry only when settled) */}
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={<NotebookPen size={14} />}
                      onClick={() => {
                        setEditingEntry(null)
                        setEntryPerson(item.person)
                      }}
                      className="flex-1 min-h-[40px] text-xs whitespace-nowrap"
                    >
                      {t('people.addEntry', 'Add entry')}
                    </Button>
                    {item.netMinor !== 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        leftIcon={<CheckCircle2 size={14} />}
                        onClick={() => setSettlingItem(item)}
                        className="flex-1 min-h-[40px] text-xs whitespace-nowrap"
                      >
                        {t('people.settleUp', 'Settle Up')}
                      </Button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-border/60 bg-surface-overlay/20 divide-y divide-border/40">
                    {displayRows.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-text-muted">
                        {t(
                          'people.noLinkedTxs',
                          'No entries or transactions linked to this contact yet.',
                        )}
                      </p>
                    ) : (
                      displayRows.map((row) =>
                        row.kind === 'transaction' ? (
                          <TransactionRow
                            key={`tx-${row.id}`}
                            transaction={row.ref}
                            category={row.ref.categoryId ? categoryMap.get(row.ref.categoryId) : undefined}
                            account={accountMap.get(row.ref.accountId)}
                            toAccount={row.ref.toAccountId ? accountMap.get(row.ref.toAccountId) : undefined}
                            hasReceipt={receiptTxIds.has(row.id)}
                            showDate={true}
                          />
                        ) : (
                          <div
                            key={`entry-${row.id}`}
                            className="px-4 py-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-text truncate">
                                  {row.note ||
                                    (row.direction === 'gave'
                                      ? t('people.youGave', 'You gave')
                                      : t('people.youGot', 'You got'))}
                                </span>
                                <Badge variant="neutral" size="sm">
                                  {t('people.noAccountBadge', 'No account')}
                                </Badge>
                              </div>
                              <span className="text-xs text-text-muted tabular-nums block mt-0.5">
                                {row.occurredOn}
                                {row.occurredTime ? ` · ${row.occurredTime}` : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {!hideBalances && (
                                <Amount
                                  minor={row.deltaMinor}
                                  currency={baseCurrency}
                                  tone={row.direction === 'gave' ? 'income' : 'expense'}
                                  showSign={true}
                                  className="text-sm font-bold tabular-nums"
                                />
                              )}
                              <button
                                type="button"
                                aria-label={t('common.edit', 'Edit')}
                                onClick={() => {
                                  setEditingEntry(row.ref)
                                  setEntryPerson(item.person)
                                }}
                                className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay"
                              >
                                <Pencil size={13} />
                              </button>
                            </div>
                          </div>
                        ),
                      )
                    )}
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {/* Add / Edit Person Modal */}
      <Modal
        isOpen={isPersonModalOpen}
        onClose={() => setIsPersonModalOpen(false)}
        title={
          editingPerson
            ? t('people.editPerson', 'Edit Person')
            : t('people.addPerson', 'Add Person')
        }
        size="sm"
      >
        <form onSubmit={handleSavePerson} className="space-y-4">
          <Input
            label={t('people.nameLabel', 'Name')}
            placeholder="e.g. Rahul, Roommate"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            required
          />
          <Input
            label={t('people.phoneLabel', 'Phone (Optional)')}
            placeholder="+91 98..."
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
          />
          <Input
            label={t('transaction.note', 'Note (Optional)')}
            placeholder="e.g. Shared apartment expenses"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
          />
          <div className="flex items-center gap-3 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsPersonModalOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {t('common.save', 'Save')}
            </Button>
          </div>
        </form>
      </Modal>

      <PersonEntryModal
        isOpen={Boolean(entryPerson)}
        onClose={() => {
          setEntryPerson(null)
          setEditingEntry(null)
        }}
        person={entryPerson}
        entry={editingEntry}
        userId={user?.id}
        baseCurrency={baseCurrency}
      />

      <SettleUpModal
        item={settlingItem}
        onClose={() => setSettlingItem(null)}
        accounts={accounts ?? []}
        userId={user?.id}
        baseCurrency={baseCurrency}
        locale={locale}
      />
    </Page>
  )
}
