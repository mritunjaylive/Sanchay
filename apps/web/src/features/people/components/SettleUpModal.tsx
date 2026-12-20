import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '@sanchay/shared'
import type { PersonLedgerItem } from '../../../domain/people'
import { personEntryRepo } from '../../../db/repositories/personEntryRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { fxService } from '../../fx/services/fxService'
import { todayLocal } from '../../../domain/dates'
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import { Button, Input, Modal, Select, toast } from '../../../ui'

const NO_ACCOUNT_VALUE = '__none__'

type OverpaymentChoice = 'record_earlier_due' | 'leave_flip'

export interface SettleUpModalProps {
  item: PersonLedgerItem | null
  onClose: () => void
  accounts: Account[]
  userId: string | undefined
  baseCurrency: string
  locale: string
}

export function SettleUpModal({
  item,
  onClose,
  accounts,
  userId,
  baseCurrency,
  locale,
}: SettleUpModalProps) {
  const { t } = useTranslation()
  const [accountId, setAccountId] = useState(NO_ACCOUNT_VALUE)
  const [amountStr, setAmountStr] = useState('')
  const [settleDate, setSettleDate] = useState(todayLocal())
  const [note, setNote] = useState('')
  const [overpaymentChoice, setOverpaymentChoice] = useState<OverpaymentChoice | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const liquidAccounts = useMemo(
    () => accounts.filter((a) => a.kind === 'cash' || a.kind === 'bank' || a.kind === 'wallet'),
    [accounts],
  )

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    accounts.forEach((a) => map.set(a.id, a))
    return map
  }, [accounts])

  useEffect(() => {
    if (!item) return
    const defaultAcc = liquidAccounts[0] ?? accounts[0]
    const accCurr = defaultAcc?.currency ?? baseCurrency
    setAccountId(defaultAcc?.id ?? NO_ACCOUNT_VALUE)
    setAmountStr(minorToDecimalString(Math.abs(item.netMinor), accCurr))
    setSettleDate(todayLocal())
    setNote(
      item.netMinor >= 0
        ? `Received settlement from ${item.person.name}`
        : `Settled IOU with ${item.person.name}`,
    )
    setOverpaymentChoice(null)
    setFormError(null)
  }, [item, liquidAccounts, accounts, baseCurrency])

  const selectedAccount = accountId !== NO_ACCOUNT_VALUE ? accountMap.get(accountId) : undefined
  const activeCurrency = selectedAccount?.currency ?? baseCurrency

  const parsedAmountMinor = useMemo(() => {
    const clean = amountStr.trim()
    if (!clean || !/^\d+(\.\d+)?$/.test(clean.replace(/,/g, ''))) return 0
    return Math.abs(parseAmountToMinor(clean, activeCurrency))
  }, [amountStr, activeCurrency])

  const absNetMinor = item ? Math.abs(item.netMinor) : 0
  // Only evaluate exact base-currency overpayment inline when currency matches baseCurrency
  const isOverpayment = Boolean(
    item &&
      activeCurrency === baseCurrency &&
      absNetMinor > 0 &&
      parsedAmountMinor > absNetMinor,
  )
  const extraMinor = isOverpayment ? parsedAmountMinor - absNetMinor : 0

  if (!item) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!userId) return
    setFormError(null)

    if (parsedAmountMinor <= 0) {
      setFormError(t('people.invalidAmount', 'Enter a positive amount'))
      return
    }

    setIsSaving(true)
    try {
      let effectiveBaseAmountMinor = parsedAmountMinor
      let fxRate = '1'

      if (selectedAccount) {
        const fxRes = await fxService.convert(
          parsedAmountMinor,
          selectedAccount.currency,
          baseCurrency,
          settleDate,
        )
        if (fxRes.status === 'unavailable' || fxRes.baseAmountMinor === null || fxRes.rate === null) {
          toast.error(
            t('transactions.fxRateUnavailable', {
              from: selectedAccount.currency,
              to: baseCurrency,
              defaultValue: `Exchange rate unavailable for ${selectedAccount.currency} → ${baseCurrency}. Sync rates online first.`,
            }),
          )
          return
        }
        effectiveBaseAmountMinor = fxRes.baseAmountMinor
        fxRate = fxRes.rate
      }

      const actualExtraMinor =
        absNetMinor > 0 && effectiveBaseAmountMinor > absNetMinor
          ? effectiveBaseAmountMinor - absNetMinor
          : 0

      if (actualExtraMinor > 0 && !overpaymentChoice) {
        setFormError(
          t(
            'people.chooseOverpaymentOption',
            'Amount is greater than the current balance. Please pick how to handle the extra amount.',
          ),
        )
        return
      }

      if (actualExtraMinor > 0 && overpaymentChoice === 'record_earlier_due') {
        // When they owe you (net > 0) and pay extra, record an earlier `gave` entry so final net = 0.
        // Mirror when you owe them (net < 0): record an earlier `got` entry.
        await personEntryRepo.create({
          userId,
          personId: item.person.id,
          direction: item.netMinor >= 0 ? 'gave' : 'got',
          amountMinor: actualExtraMinor,
          occurredOn: settleDate,
          occurredTime: '00:00',
          note: t('people.earlierDueAutoNote', 'Earlier due recorded during settlement'),
        })
      }

      if (selectedAccount) {
        // Positive net = they owe you -> settling means you receive income back.
        // Negative net = you owe them -> settling means you pay expense out.
        const txType = item.netMinor >= 0 ? 'income' : 'expense'
        await transactionRepo.create({
          userId,
          type: txType,
          accountId: selectedAccount.id,
          toAccountId: null,
          amountMinor: parsedAmountMinor,
          toAmountMinor: null,
          baseAmountMinor: effectiveBaseAmountMinor,
          fxRate,
          occurredOn: settleDate,
          occurredTime: null,
          categoryId: null,
          payee: item.person.name,
          note: note.trim() || null,
          paymentMethod: null,
          adjustmentSign: null,
          recurringRuleId: null,
          recurringOccurrenceDate: null,
          personId: item.person.id,
          iouDirection: 'settled',
          source: 'manual',
        })
      } else {
        // No account chosen -> account-less entry in opposite direction to reduce net balance
        await personEntryRepo.create({
          userId,
          personId: item.person.id,
          direction: item.netMinor >= 0 ? 'got' : 'gave',
          amountMinor: effectiveBaseAmountMinor,
          occurredOn: settleDate,
          occurredTime: null,
          note: note.trim().slice(0, 500) || null,
        })
      }

      toast.success(
        t('people.settledToast', {
          name: item.person.name,
          defaultValue: `Recorded settlement with ${item.person.name}`,
        }),
      )
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Modal
      isOpen={Boolean(item)}
      onClose={onClose}
      title={t('people.settleWith', {
        name: item.person.name,
        defaultValue: `Settle Up with ${item.person.name}`,
      })}
      size="sm"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="p-3 rounded-xl bg-surface-overlay/60 text-xs text-text-muted">
          {selectedAccount
            ? item.netMinor >= 0
              ? t('people.settleReceiveHint', {
                  name: item.person.name,
                  defaultValue: `Records money received back from ${item.person.name} into the selected account.`,
                })
              : t('people.settlePayHint', {
                  name: item.person.name,
                  defaultValue: `Records money paid back to ${item.person.name} from the selected account.`,
                })
            : item.netMinor >= 0
              ? t('people.settleNoAccountReceiveHint', {
                  name: item.person.name,
                  defaultValue: `Records an account-less "You got" entry from ${item.person.name}. Account balances won't change.`,
                })
              : t('people.settleNoAccountPayHint', {
                  name: item.person.name,
                  defaultValue: `Records an account-less "You gave" entry to ${item.person.name}. Account balances won't change.`,
                })}
        </div>

        <Select
          label={t('transaction.account', 'Account')}
          value={accountId}
          onChange={(e) => {
            setAccountId(e.target.value)
            setOverpaymentChoice(null)
            setFormError(null)
          }}
          options={[
            {
              value: NO_ACCOUNT_VALUE,
              label: t('people.noAccountOption', "Don't record in any account"),
            },
            ...accounts.map((a) => ({
              value: a.id,
              label: `${a.name} (${a.currency})`,
            })),
          ]}
        />

        <Input
          type="text"
          inputMode="decimal"
          label={t('transaction.amount', 'Amount')}
          value={amountStr}
          onChange={(e) => {
            setAmountStr(e.target.value)
            setOverpaymentChoice(null)
            setFormError(null)
          }}
          required
        />

        {isOverpayment && (
          <div
            data-testid="overpayment-guard"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5"
          >
            <p className="text-xs font-semibold text-text">
              {t('people.overpaymentTitle', {
                extra: formatMoney(extraMinor, baseCurrency, locale),
                defaultValue: `This is ${formatMoney(extraMinor, baseCurrency, locale)} more than the current balance. How should we handle the extra amount?`,
              })}
            </p>
            <label
              className={cn(
                'flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer text-xs transition-colors',
                overpaymentChoice === 'record_earlier_due'
                  ? 'border-primary bg-primary/10 text-text'
                  : 'border-border bg-surface text-text-muted',
              )}
            >
              <input
                type="radio"
                name="overpaymentChoice"
                value="record_earlier_due"
                checked={overpaymentChoice === 'record_earlier_due'}
                onChange={() => {
                  setOverpaymentChoice('record_earlier_due')
                  setFormError(null)
                }}
                className="mt-0.5 accent-primary"
              />
              <span>
                {t('people.overpaymentRecordDue', {
                  extra: formatMoney(extraMinor, baseCurrency, locale),
                  defaultValue: `Record the extra ${formatMoney(extraMinor, baseCurrency, locale)} as an earlier due I never entered`,
                })}
              </span>
            </label>
            <label
              className={cn(
                'flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer text-xs transition-colors',
                overpaymentChoice === 'leave_flip'
                  ? 'border-primary bg-primary/10 text-text'
                  : 'border-border bg-surface text-text-muted',
              )}
            >
              <input
                type="radio"
                name="overpaymentChoice"
                value="leave_flip"
                checked={overpaymentChoice === 'leave_flip'}
                onChange={() => {
                  setOverpaymentChoice('leave_flip')
                  setFormError(null)
                }}
                className="mt-0.5 accent-primary"
              />
              <span>
                {t('people.overpaymentLeaveFlip', 'Leave it, the balance will flip')}
              </span>
            </label>
          </div>
        )}

        <Input
          type="date"
          label={t('transaction.date', 'Date')}
          value={settleDate}
          onChange={(e) => setSettleDate(e.target.value)}
          required
        />

        <Input
          label={t('transaction.note', 'Note')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        {formError && (
          <p role="alert" className="text-xs font-medium text-danger">
            {formError}
          </p>
        )}

        <div className="flex items-center gap-3 pt-2 border-t border-border">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" className="flex-1" isLoading={isSaving}>
            {t('people.confirmSettle', 'Record Settlement')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
