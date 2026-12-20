import React, { useMemo, useState } from 'react'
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
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false)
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

            return (
              <Card key={item.person.id} className="p-0 rounded-2xl overflow-hidden">
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-wrap gap-y-1.5">
                  <div className="flex items-center gap-3 min-w-0 text-left flex-1">
                    <Link
                      to={`/people/${item.person.id}`}
                      aria-label={item.person.name}
                      className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold text-sm flex items-center justify-center shrink-0 hover:bg-primary/20 transition-colors"
                    >
                      {item.person.name.charAt(0).toUpperCase()}
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          to={`/people/${item.person.id}`}
                          className="font-bold text-[15px] text-text truncate hover:underline"
                        >
                          {item.person.name}
                        </Link>
                        <Badge variant={statusVariant} size="sm">
                          {statusLabel}
                        </Badge>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : item.person.id)}
                        className="flex items-center gap-3 text-xs text-text-muted mt-0.5 flex-wrap hover:text-text"
                      >
                        <span>
                          {totalRecords} {t('people.entries', 'entries')}
                        </span>
                        {item.person.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone size={10} />
                            {item.person.phone}
                          </span>
                        )}
                        {item.person.note && (
                          <span className="truncate max-w-[200px]">{item.person.note}</span>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 gap-y-1.5 shrink-0">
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
                        className="font-bold text-sm tabular-nums"
                      />
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={<NotebookPen size={14} />}
                      onClick={() => {
                        setEditingEntry(null)
                        setEntryPerson(item.person)
                      }}
                      className="h-8 text-xs"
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
                        className="h-8 text-xs"
                      >
                        {t('people.settleUp', 'Settle Up')}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(item.person)}
                      aria-label={t('common.edit', 'Edit')}
                      className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePerson(item.person)}
                      aria-label={t('common.delete', 'Delete')}
                      className="p-1.5 rounded-lg text-text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : item.person.id)}
                      aria-label={t('common.expand', 'Toggle history')}
                      className="p-1.5 rounded-lg text-text-muted hover:text-text transition-colors"
                    >
                      <ChevronDown
                        size={15}
                        className={isExpanded ? 'rotate-180 transition-transform' : 'transition-transform'}
                      />
                    </button>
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
