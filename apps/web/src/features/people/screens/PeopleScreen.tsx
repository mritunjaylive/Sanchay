import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { personRepo } from '../../../db/repositories/personRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { calculatePeopleLedger, type PersonLedgerItem } from '../../../domain/people'
import { todayLocal } from '../../../domain/dates'
import { fxService } from '../../fx/services/fxService'
import { minorToDecimalString, parseAmountToMinor } from '../../../lib/money'
import {
  Page,
  PageHeader,
  Card,
  Amount,
  Button,
  Input,
  Select,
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
} from 'lucide-react'
import type { Account, Category, Person } from '@sanchay/shared'

export default function PeopleScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, hideBalances } = useSettingsStore()

  const todayStr = todayLocal()
  const people = useLiveQuery(() => db.people.filter((p) => !p.deletedAt).sortBy('name'), [])
  const transactions = useAllTransactions()
  const receiptTxIds = useReceiptTransactionIds()
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).sortBy('sortOrder'), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false)
  const [editingPerson, setEditingPerson] = useState<Person | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [phoneInput, setPhoneInput] = useState('')
  const [noteInput, setNoteInput] = useState('')

  const [settlingItem, setSettlingItem] = useState<PersonLedgerItem | null>(null)
  const [settleAccountId, setSettleAccountId] = useState('')
  const [settleAmountStr, setSettleAmountStr] = useState('')
  const [settleDate, setSettleDate] = useState(todayStr)
  const [settleNote, setSettleNote] = useState('')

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

  const liquidAccounts = useMemo(
    () =>
      (accounts ?? []).filter(
        (a) => a.kind === 'cash' || a.kind === 'bank' || a.kind === 'wallet',
      ),
    [accounts],
  )

  const summary = useMemo(() => {
    if (!people || !transactions) return null
    return calculatePeopleLedger(people, transactions)
  }, [people, transactions])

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

  const openSettleModal = (item: PersonLedgerItem) => {
    const defaultAcc = liquidAccounts[0] ?? accounts?.[0]
    const accCurr = defaultAcc?.currency ?? baseCurrency
    setSettlingItem(item)
    setSettleAccountId(defaultAcc?.id ?? '')
    setSettleAmountStr(minorToDecimalString(Math.abs(item.netMinor), accCurr))
    setSettleDate(todayStr)
    setSettleNote(
      item.netMinor >= 0
        ? `Received settlement from ${item.person.name}`
        : `Settled IOU with ${item.person.name}`,
    )
  }

  const handleSettleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!settlingItem || !user?.id || !settleAccountId) return
    const acc = accountMap.get(settleAccountId)
    if (!acc) return

    const amountMinor = Math.abs(parseAmountToMinor(settleAmountStr || '0', acc.currency))
    if (amountMinor <= 0) return

    const fxRes = await fxService.convert(
      amountMinor,
      acc.currency,
      baseCurrency,
      settleDate,
    )
    if (fxRes.status === 'unavailable' || fxRes.baseAmountMinor === null || fxRes.rate === null) {
      toast.error(
        t('transactions.fxRateUnavailable', {
          from: acc.currency,
          to: baseCurrency,
          defaultValue: `Exchange rate unavailable for ${acc.currency} → ${baseCurrency}. Sync rates online first.`,
        }),
      )
      return
    }

    // Positive net = they owe you -> settling means you receive income back.
    // Negative net = you owe them -> settling means you pay expense out.
    const txType = settlingItem.netMinor >= 0 ? 'income' : 'expense'

    await transactionRepo.create({
      userId: user.id,
      type: txType,
      accountId: acc.id,
      toAccountId: null,
      amountMinor,
      toAmountMinor: null,
      baseAmountMinor: fxRes.baseAmountMinor,
      fxRate: fxRes.rate,
      occurredOn: settleDate,
      occurredTime: null,
      categoryId: null,
      payee: settlingItem.person.name,
      note: settleNote.trim() || null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      personId: settlingItem.person.id,
      iouDirection: 'settled',
      source: 'manual',
    })

    toast.success(
      t('people.settledToast', {
        name: settlingItem.person.name,
        defaultValue: `Recorded settlement with ${settlingItem.person.name}`,
      }),
    )
    setSettlingItem(null)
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
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={15} />}
            onClick={openAddModal}
          >
            {t('people.addPerson', 'Add Person')}
          </Button>
        }
      />

      {/* Aggregate KPI Cards (hidden when no contacts yet) */}
      {summary.items.length > 0 && (
        <div className="space-y-2.5 stagger-in">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <Card variant="hero" className="p-3 space-y-1 overflow-hidden">
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted block truncate">
                {t('people.owedToYou', 'Owed to You')}
              </span>
              {hideBalances ? (
                <span className="text-lg font-extrabold text-text block">••••••</span>
              ) : (
                <Amount
                  minor={summary.totalOwedToYouMinor}
                  currency={baseCurrency}
                  tone="income"
                  showSign={false}
                  size="lg"
                  className="text-lg sm:text-xl font-extrabold block tabular-nums whitespace-nowrap"
                />
              )}
            </Card>
            <Card variant="hero" className="p-3 space-y-1 overflow-hidden">
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted block truncate">
                {t('people.youOwe', 'You Owe')}
              </span>
              {hideBalances ? (
                <span className="text-lg font-extrabold text-text block">••••••</span>
              ) : (
                <Amount
                  minor={summary.totalYouOweMinor}
                  currency={baseCurrency}
                  tone={summary.totalYouOweMinor > 0 ? 'expense' : 'neutral'}
                  showSign={false}
                  size="lg"
                  className="text-lg sm:text-xl font-extrabold block tabular-nums whitespace-nowrap"
                />
              )}
            </Card>
          </div>
          <Card variant="hero" className="p-3 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {t('people.netBalance', 'Net IOU Balance')}
            </span>
            {hideBalances ? (
              <span className="text-base font-extrabold text-text">••••••</span>
            ) : (
              <Amount
                minor={summary.netBalanceMinor}
                currency={baseCurrency}
                tone={
                  summary.netBalanceMinor > 0
                    ? 'income'
                    : summary.netBalanceMinor < 0
                      ? 'danger'
                      : 'neutral'
                }
                showSign={true}
                size="lg"
                className="text-lg sm:text-xl font-extrabold tabular-nums whitespace-nowrap"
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
            'Add a friend or colleague, then tag lent or borrowed expenses in More Options while logging a transaction.',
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

            return (
              <Card key={item.person.id} className="p-0 rounded-2xl overflow-hidden">
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-wrap gap-y-1.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : item.person.id)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <div className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold text-sm flex items-center justify-center shrink-0">
                      {item.person.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[15px] text-text truncate">
                          {item.person.name}
                        </span>
                        <Badge variant={statusVariant} size="sm">
                          {statusLabel}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-text-muted mt-0.5 flex-wrap">
                        <span>
                          {item.txCount} {t('people.entries', 'entries')}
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
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 gap-y-1.5 shrink-0">
                    {!hideBalances && (
                      <Amount
                        minor={Math.abs(item.netMinor)}
                        currency={baseCurrency}
                        tone={
                          item.netMinor > 0
                            ? 'income'
                            : item.netMinor < 0
                              ? 'danger'
                              : 'neutral'
                        }
                        showSign={false}
                        className="font-extrabold text-sm tabular-nums"
                      />
                    )}
                    {item.netMinor !== 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        leftIcon={<CheckCircle2 size={14} />}
                        onClick={() => openSettleModal(item)}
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
                    {item.transactions.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-text-muted">
                        {t(
                          'people.noLinkedTxs',
                          'No transactions linked to this contact yet.',
                        )}
                      </p>
                    ) : (
                      item.transactions.map((tx) => (
                        <TransactionRow
                          key={tx.id}
                          transaction={tx}
                          category={tx.categoryId ? categoryMap.get(tx.categoryId) : undefined}
                          account={accountMap.get(tx.accountId)}
                          toAccount={tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined}
                          hasReceipt={receiptTxIds.has(tx.id)}
                          showDate={true}
                        />
                      ))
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

      {/* Settle Up Modal */}
      <Modal
        isOpen={Boolean(settlingItem)}
        onClose={() => setSettlingItem(null)}
        title={
          settlingItem
            ? t('people.settleWith', {
                name: settlingItem.person.name,
                defaultValue: `Settle Up with ${settlingItem.person.name}`,
              })
            : t('people.settleUp', 'Settle Up')
        }
        size="sm"
      >
        {settlingItem && (
          <form onSubmit={handleSettleSubmit} className="space-y-4">
            <div className="p-3 rounded-xl bg-surface-overlay/60 text-xs text-text-muted">
              {settlingItem.netMinor >= 0
                ? t('people.settleReceiveHint', {
                    name: settlingItem.person.name,
                    defaultValue: `Records money received back from ${settlingItem.person.name} into the selected account.`,
                  })
                : t('people.settlePayHint', {
                    name: settlingItem.person.name,
                    defaultValue: `Records money paid back to ${settlingItem.person.name} from the selected account.`,
                  })}
            </div>

            <Select
              label={t('transaction.account', 'Account')}
              value={settleAccountId}
              onChange={(e) => setSettleAccountId(e.target.value)}
              options={(accounts ?? []).map((a) => ({
                value: a.id,
                label: `${a.name} (${a.currency})`,
              }))}
            />

            <Input
              type="text"
              inputMode="decimal"
              label={t('transaction.amount', 'Amount')}
              value={settleAmountStr}
              onChange={(e) => setSettleAmountStr(e.target.value)}
              required
            />

            <Input
              type="date"
              label={t('transaction.date', 'Date')}
              value={settleDate}
              onChange={(e) => setSettleDate(e.target.value)}
              required
            />

            <Input
              label={t('transaction.note', 'Note')}
              value={settleNote}
              onChange={(e) => setSettleNote(e.target.value)}
            />

            <div className="flex items-center gap-3 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setSettlingItem(null)}
              >
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" className="flex-1">
                {t('people.confirmSettle', 'Record Settlement')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </Page>
  )
}
