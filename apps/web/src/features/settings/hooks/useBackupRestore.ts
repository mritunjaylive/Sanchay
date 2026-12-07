import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { confirmDialog, toast } from '../../../ui'
import {
  parseEncryptedBackup,
  parseJsonBackup,
  restoreBackupPayload,
  summarizeBackupPayload,
  type BackupRestoreSummary,
  type SanchayBackupPayload,
} from '../../../lib/backup'

export function useBackupRestore(userId?: string) {
  const { t } = useTranslation()

  const [encRawText, setEncRawText] = useState<string | null>(null)
  const [encPassphrase, setEncPassphrase] = useState('')
  const [encError, setEncError] = useState<string | null>(null)
  const [isDecrypting, setIsDecrypting] = useState(false)
  const [restoreSummary, setRestoreSummary] = useState<BackupRestoreSummary | null>(null)

  const confirmAndRestore = async (payload: SanchayBackupPayload): Promise<BackupRestoreSummary | null> => {
    const summary = summarizeBackupPayload(payload)
    const msg = t('import.restoreConfirmMsg', {
      transactions: summary.transactions,
      accounts: summary.accounts,
      categories: summary.categories,
      budgets: summary.budgets,
      goals: summary.goals,
      defaultValue: `Restore ${summary.transactions} transactions, ${summary.accounts} accounts, ${summary.categories} categories, ${summary.budgets} budgets, and ${summary.goals} goals locally and queue sync?`,
    })

    const confirmed = await confirmDialog({
      title: t('import.restoreConfirmTitle', 'Restore Backup'),
      message: msg,
      confirmLabel: t('import.restoreAction', 'Restore Backup'),
      variant: 'default',
    })
    if (!confirmed) return null

    const restored = await restoreBackupPayload(payload, userId)
    setRestoreSummary(restored)
    toast.success(
      t('import.backupRestoredToast', {
        count: restored.totalRows,
        defaultValue: `Restored ${restored.totalRows} records locally`,
      }),
    )
    return restored
  }

  const handleBackupFile = async (file: File) => {
    const lowerName = file.name.toLowerCase()
    const content = await file.text()

    if (lowerName.endsWith('.sanchay.enc') || lowerName.endsWith('.enc')) {
      setEncRawText(content)
      setEncPassphrase('')
      setEncError(null)
      return
    }

    if (lowerName.endsWith('.json')) {
      try {
        const payload = parseJsonBackup(content)
        await confirmAndRestore(payload)
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : t('import.invalidJsonBackup', 'Invalid Sanchay JSON backup file.'),
        )
      }
    }
  }

  const submitDecryptAndRestore = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!encRawText) return
    setIsDecrypting(true)
    setEncError(null)
    try {
      const payload = await parseEncryptedBackup(encRawText, encPassphrase)
      setEncRawText(null)
      setEncPassphrase('')
      await confirmAndRestore(payload)
    } catch (err) {
      setEncError(
        err instanceof Error && err.message.includes('Invalid')
          ? err.message
          : t('import.decryptFailed', 'Incorrect passphrase or corrupted encrypted backup file.'),
      )
    } finally {
      setIsDecrypting(false)
    }
  }

  const closeDecryptModal = () => {
    setEncRawText(null)
    setEncPassphrase('')
    setEncError(null)
  }

  return {
    isDecryptModalOpen: Boolean(encRawText),
    encPassphrase,
    setEncPassphrase,
    encError,
    isDecrypting,
    restoreSummary,
    handleBackupFile,
    submitDecryptAndRestore,
    closeDecryptModal,
  }
}
