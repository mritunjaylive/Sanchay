import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { lightTap } from '../../../lib/haptics'

export function QuickAddFAB() {
  const navigate = useNavigate()
  const { t } = useTranslation()

  return (
    <button
      type="button"
      onClick={() => {
        lightTap()
        navigate('/transactions/new')
      }}
      aria-label={t('transactions.addTransaction', 'Add Transaction')}
      className="relative -top-4 mb-[env(safe-area-inset-bottom)] w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center hover:brightness-110 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 shrink-0"
    >
      <Plus size={26} strokeWidth={2.5} />
    </button>
  )
}
