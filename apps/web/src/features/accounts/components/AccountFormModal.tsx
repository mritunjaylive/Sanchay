import React, { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BottomSheet, Button, Input, Select, SheetFooterActions } from '../../../ui'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { todayLocal } from '../../../domain/dates'
import { minorToDecimalString, parseAmountToMinor } from '../../../lib/money'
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
  const formId = useId()

  const [name, setName] = useState('')
  const [kind, setKind] = useState<AccountKind>('bank')
  const [currency, setCurrency] = useState(baseCurrency)
  const [openingBalanceStr, setOpeningBalanceStr] = useState('0')
  const [billedStr, setBilledStr] = useState('0')
  const [unbilledStr, setUnbilledStr] = useState('0')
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
      const isLiability = LIABILITY_KINDS.includes(editingAccount.kind as AccountKind)
      setOpeningBalanceStr(
        minorToDecimalString(
          isLiability ? Math.abs(editingAccount.openingBalanceMinor) : editingAccount.openingBalanceMinor,
          editingAccount.currency,
        ),
      )
      const billed = Math.max(0, editingAccount.openingBilledMinor ?? 0)
      const totalOpen =
        editingAccount.openingBalanceMinor < 0 ? Math.abs(editingAccount.openingBalanceMinor) : 0
      const unbilled = Math.max(0, totalOpen - billed)
      setBilledStr(minorToDecimalString(billed, editingAccount.currency))
      setUnbilledStr(minorToDecimalString(unbilled, editingAccount.currency))
      setExcludeFromNetWorth(Boolean(editingAccount.excludeFromNetWorth))
      setCreditLimitStr(
        editingAccount.creditLimitMinor != null
          ? minorToDecimalString(editingAccount.creditLimitMinor, editingAccount.currency)
          : '',
      )
      setStatementDay(editingAccount.statementDay != null ? String(editingAccount.statementDay) : '')
      setPaymentDueDay(editingAccount.dueDay != null ? String(editingAccount.dueDay) : '')
    } else {
      setName('')
      setKind('bank')
      setCurrency(baseCurrency)
      setOpeningBalanceStr('0')
      setBilledStr('0')
      setUnbilledStr('0')
      setExcludeFromNetWorth(false)
      setCreditLimitStr('')
      setStatementDay('')
      setPaymentDueDay('')
    }
  }, [isOpen, editingAccount, baseCurrency])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!userId || !name.trim()) return

    const isCreditLine = kind === 'credit_card' || kind === 'pay_later'
    const isLiability = LIABILITY_KINDS.includes(kind)
    const creditLimitMinor = creditLimitStr ? parseAmountToMinor(creditLimitStr, currency) : null
    const parsedStatementDay = statementDay ? parseInt(statementDay, 10) : null
    const parsedDueDay = paymentDueDay ? parseInt(paymentDueDay, 10) : null

    let openingBilledMinor = 0
    let openingBalanceMinor = 0
    if (isCreditLine) {
      openingBilledMinor = Math.max(0, Math.abs(parseAmountToMinor(billedStr || '0', currency)))
      const openingUnbilledMinor = Math.max(
        0,
        Math.abs(parseAmountToMinor(unbilledStr || '0', currency)),
      )
      openingBalanceMinor = -(openingBilledMinor + openingUnbilledMinor)
    } else {
      const openingMinor = parseAmountToMinor(openingBalanceStr || '0', currency)
      openingBalanceMinor = isLiability ? -Math.abs(openingMinor) : openingMinor
    }

    if (editingAccount) {
      await accountRepo.update(editingAccount.id, {
        name: name.trim(),
        kind,
        currency,
        openingBalanceMinor,
        openingBilledMinor,
        excludeFromNetWorth,
        creditLimitMinor,
        statementDay: parsedStatementDay,
        dueDay: parsedDueDay,
      })
    } else {
      await accountRepo.create({
        userId,
        name: name.trim(),
        kind,
        currency,
        openingBalanceMinor,
        openingBilledMinor,
        openingDate: todayLocal(),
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

    onClose()
  }

  const isCreditLine = kind === 'credit_card' || kind === 'pay_later'

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        editingAccount
          ? t('accounts.editAccount', 'Edit Account')
          : t('accounts.newAccount', 'New Account')
      }
      footer={
        <SheetFooterActions>
          <Button type="button" variant="outline" className="flex-1 sm:flex-none h-11 sm:h-10" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" className="flex-1 sm:flex-none h-11 sm:h-10">
            {t('common.save', 'Save')}
          </Button>
        </SheetFooterActions>
      }
    >
      <form id={formId} onSubmit={handleSave} className="space-y-4">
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

        {isCreditLine ? (
          <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-2.5 border border-border/50">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Input
                  type="text"
                  inputMode="decimal"
                  label={t('accounts.billedAmountLabel', 'Billed Amount (Payable / Dues)')}
                  placeholder="0.00"
                  value={billedStr}
                  onChange={(e) => setBilledStr(e.target.value)}
                />
                <p className="text-xs text-text-muted mt-1 leading-snug">
                  {t('accounts.billedAmountHint', 'Already billed statement due, not yet paid')}
                </p>
              </div>
              <div>
                <Input
                  type="text"
                  inputMode="decimal"
                  label={t('accounts.unbilledAmountLabel', 'Unbilled Amount (Outstanding)')}
                  placeholder="0.00"
                  value={unbilledStr}
                  onChange={(e) => setUnbilledStr(e.target.value)}
                />
                <p className="text-xs text-text-muted mt-1 leading-snug">
                  {t('accounts.unbilledAmountHint', 'Current-cycle spends not yet billed')}
                </p>
              </div>
            </div>
          </div>
        ) : (
          !editingAccount && (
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
          )
        )}

        {isCreditLine && (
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
      </form>
    </BottomSheet>
  )
}
