import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input, Select, Modal } from '../../../ui'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { fxService } from '../../fx/services/fxService'
import { todayLocal } from '../../../domain/dates'
import { getCardStatementDates, UNBILLED_OPENING_NOTE } from '../../../domain/creditCards'
import { parseAmountToMinor } from '../../../lib/money'
import { LIABILITY_KINDS, type Account, type AccountKind } from '@sanchay/shared'

interface AccountFormModalProps {
  isOpen: boolean
  onClose: () => void
  editingAccount?: Account | null | undefined
  userId?: string | undefined
  baseCurrency: string
  nextSortOrder: number
}

export const AccountFormModal: React.FC<AccountFormModalProps> = ({
  isOpen,
  onClose,
  editingAccount = null,
  userId,
  baseCurrency,
  nextSortOrder,
}) => {
  const { t } = useTranslation()

  const [name, setName] = useState('')
  const [kind, setKind] = useState<AccountKind>('bank')
  const [currency, setCurrency] = useState(baseCurrency)
  const [openingBalanceStr, setOpeningBalanceStr] = useState('0')
  const [currentDueStr, setCurrentDueStr] = useState('0')
  const [formError, setFormError] = useState<string | null>(null)
  const [excludeFromNetWorth, setExcludeFromNetWorth] = useState(false)
  const [creditLimitStr, setCreditLimitStr] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [paymentDueDay, setPaymentDueDay] = useState('')

  useEffect(() => {
    if (!isOpen) return
    if (editingAccount) {
      setName(editingAccount.name)
      setKind(editingAccount.kind as AccountKind)
      setCurrency(editingAccount.currency)
      setOpeningBalanceStr('0')
      setCurrentDueStr('0')
      setFormError(null)
      setExcludeFromNetWorth(Boolean(editingAccount.excludeFromNetWorth))
      setCreditLimitStr(
        editingAccount.creditLimitMinor != null
          ? String(editingAccount.creditLimitMinor / 100)
          : '',
      )
      setStatementDay(editingAccount.statementDay != null ? String(editingAccount.statementDay) : '')
      setPaymentDueDay(editingAccount.dueDay != null ? String(editingAccount.dueDay) : '')
    } else {
      setName('')
      setKind('bank')
      setCurrency(baseCurrency)
      setOpeningBalanceStr('0')
      setCurrentDueStr('0')
      setFormError(null)
      setExcludeFromNetWorth(false)
      setCreditLimitStr('')
      setStatementDay('')
      setPaymentDueDay('')
    }
  }, [isOpen, editingAccount, baseCurrency])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!userId || !name.trim()) return
    setFormError(null)

    const isCreditLine = kind === 'credit_card' || kind === 'pay_later'
    const isLiability = LIABILITY_KINDS.includes(kind)
    const creditLimitMinor = creditLimitStr ? parseAmountToMinor(creditLimitStr, currency) : null
    const parsedStatementDay = statementDay ? parseInt(statementDay, 10) : null
    const parsedDueDay = paymentDueDay ? parseInt(paymentDueDay, 10) : null

    if (editingAccount) {
      await accountRepo.update(editingAccount.id, {
        name: name.trim(),
        kind,
        currency,
        excludeFromNetWorth,
        creditLimitMinor,
        statementDay: parsedStatementDay,
        dueDay: parsedDueDay,
      })
    } else {
      const todayStr = todayLocal()
      if (isCreditLine) {
        const billedMinor = Math.max(0, Math.abs(parseAmountToMinor(currentDueStr || '0', currency)))
        const hasTotalStr = openingBalanceStr.trim() !== ''
        const totalOutstandingMinor = hasTotalStr
          ? Math.max(0, Math.abs(parseAmountToMinor(openingBalanceStr, currency)))
          : billedMinor

        if (hasTotalStr && billedMinor > totalOutstandingMinor) {
          setFormError(
            t(
              'accounts.dueExceedsOutstanding',
              'Current due cannot exceed your total outstanding balance.',
            ),
          )
          return
        }

        const unbilledMinor = Math.max(0, totalOutstandingMinor - billedMinor)
        const openingDate =
          parsedStatementDay && parsedDueDay
            ? getCardStatementDates(
                { statementDay: parsedStatementDay, dueDay: parsedDueDay } as Account,
                todayStr,
              )?.lastStatementDate ?? todayStr
            : todayStr

        const createdAccount = await accountRepo.create({
          userId,
          name: name.trim(),
          kind,
          currency,
          openingBalanceMinor: -billedMinor,
          openingDate,
          creditLimitMinor,
          statementDay: parsedStatementDay,
          dueDay: parsedDueDay,
          excludeFromNetWorth,
          icon: null,
          color: null,
          sortOrder: nextSortOrder,
          archivedAt: null,
          note: null,
        })

        if (unbilledMinor > 0) {
          const { baseAmountMinor, rateUsed } = await fxService.convert(
            unbilledMinor,
            currency,
            baseCurrency,
            todayStr,
          )
          await transactionRepo.create({
            userId,
            type: 'adjustment',
            accountId: createdAccount.id,
            toAccountId: null,
            amountMinor: unbilledMinor,
            toAmountMinor: null,
            baseAmountMinor,
            fxRate: rateUsed,
            occurredOn: todayStr,
            occurredTime: null,
            categoryId: null,
            payee: 'Opening Unbilled Balance',
            note: UNBILLED_OPENING_NOTE,
            paymentMethod: null,
            recurringRuleId: null,
            recurringOccurrenceDate: null,
            adjustmentSign: '-',
            source: 'manual',
            tagIds: [],
          })
        }
      } else {
        const openingMinor = parseAmountToMinor(openingBalanceStr || '0', currency)
        const signedOpeningMinor = isLiability ? -Math.abs(openingMinor) : openingMinor
        await accountRepo.create({
          userId,
          name: name.trim(),
          kind,
          currency,
          openingBalanceMinor: signedOpeningMinor,
          openingDate: todayStr,
          creditLimitMinor,
          statementDay: parsedStatementDay,
          dueDay: parsedDueDay,
          excludeFromNetWorth,
          icon: null,
          color: null,
          sortOrder: nextSortOrder,
          archivedAt: null,
          note: null,
        })
      }
    }

    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        editingAccount
          ? t('accounts.editAccount', 'Edit Account')
          : t('accounts.newAccount', 'New Account')
      }
    >
      <form onSubmit={handleSave} className="space-y-4 py-1">
        <Input
          label={t('accounts.accountName', 'Account Name')}
          placeholder="e.g. HDFC Bank, ICICI Amazon Pay, Cash"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <div className="grid grid-cols-2 gap-3">
          <Select
            label={t('accounts.accountKind', 'Account Type')}
            value={kind}
            onChange={(e) => setKind(e.target.value as AccountKind)}
            options={[
              { value: 'bank', label: t('account.kinds.bank', 'Bank Account') },
              { value: 'cash', label: t('account.kinds.cash', 'Cash in Hand') },
              { value: 'wallet', label: t('account.kinds.wallet', 'Digital Wallet') },
              { value: 'savings', label: t('account.kinds.savings', 'Savings') },
              { value: 'credit_card', label: t('account.kinds.credit_card', 'Credit Card') },
              { value: 'pay_later', label: t('account.kinds.pay_later', 'PayLater') },
              { value: 'loan', label: t('account.kinds.loan', 'Loan / Debt') },
              { value: 'investment', label: t('account.kinds.investment', 'Investment') },
              { value: 'other_asset', label: t('account.kinds.other_asset', 'Other Asset') },
              {
                value: 'other_liability',
                label: t('account.kinds.other_liability', 'Other Liability'),
              },
            ]}
          />

          <Input
            label={t('account.currency', 'Currency')}
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            maxLength={3}
            required
          />
        </div>

        {!editingAccount &&
          (kind === 'credit_card' || kind === 'pay_later' ? (
            <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-2.5 border border-border/50">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  type="text"
                  inputMode="decimal"
                  label={t('accounts.currentDueBilled', 'Current Due (Billed)')}
                  placeholder="0.00"
                  value={currentDueStr}
                  onChange={(e) => {
                    setCurrentDueStr(e.target.value)
                    setFormError(null)
                  }}
                />
                <Input
                  type="text"
                  inputMode="decimal"
                  label={t('accounts.totalOutstanding', 'Total Outstanding Balance')}
                  placeholder="0.00"
                  value={openingBalanceStr}
                  onChange={(e) => {
                    setOpeningBalanceStr(e.target.value)
                    setFormError(null)
                  }}
                />
              </div>
              <p className="text-[11px] text-text-muted leading-snug">
                {t(
                  'accounts.currentDueHint',
                  'Current due is the billed statement portion included inside your total outstanding balance.',
                )}
              </p>
              {formError && <p className="text-xs font-medium text-danger">{formError}</p>}
            </div>
          ) : (
            <Input
              type="text"
              inputMode="decimal"
              label={
                LIABILITY_KINDS.includes(kind)
                  ? t('accounts.openingOutstanding', 'Opening Outstanding Balance')
                  : t('account.openingBalance', 'Opening Balance')
              }
              placeholder="0.00"
              value={openingBalanceStr}
              onChange={(e) => setOpeningBalanceStr(e.target.value)}
            />
          ))}

        {(kind === 'credit_card' || kind === 'pay_later') && (
          <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-3 border border-border/40">
            <span className="text-xs font-semibold text-text block">
              {kind === 'pay_later'
                ? t('accounts.payLaterDetails', 'PayLater Details')
                : t('accounts.creditCardDetails', 'Credit Card Details')}
            </span>
            <Input
              type="text"
              inputMode="decimal"
              label={t('accounts.creditLimit', 'Credit Limit')}
              placeholder="e.g. 100000"
              value={creditLimitStr}
              onChange={(e) => setCreditLimitStr(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                type="number"
                min="1"
                max="31"
                label={t('accounts.statementDay', 'Statement Day (1–31)')}
                placeholder="e.g. 15"
                value={statementDay}
                onChange={(e) => setStatementDay(e.target.value)}
              />
              <Input
                type="number"
                min="1"
                max="31"
                label={t('accounts.paymentDueDay', 'Due Day (1–31)')}
                placeholder="e.g. 5"
                value={paymentDueDay}
                onChange={(e) => setPaymentDueDay(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            id="excludeNetWorth"
            checked={excludeFromNetWorth}
            onChange={(e) => setExcludeFromNetWorth(e.target.checked)}
            className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
          />
          <label htmlFor="excludeNetWorth" className="text-xs font-medium text-text cursor-pointer">
            {t('account.excludeFromNetWorth', 'Exclude from net worth')}
          </label>
        </div>

        <div className="flex items-center gap-3 pt-3 border-t border-border">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" className="flex-1">
            {t('common.save', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
