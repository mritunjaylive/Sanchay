import React from 'react'
import { useTranslation } from 'react-i18next'
import { KeyRound } from 'lucide-react'
import { Button, Input, Modal } from '../../../ui'

interface DecryptBackupModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
  passphrase: string
  setPassphrase: (val: string) => void
  error: string | null
  isDecrypting: boolean
}

export const DecryptBackupModal: React.FC<DecryptBackupModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  passphrase,
  setPassphrase,
  error,
  isDecrypting,
}) => {
  const { t } = useTranslation()

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('import.decryptBackupTitle', 'Decrypt Backup (.sanchay.enc)')}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <KeyRound size={15} className="text-primary shrink-0" />
          <span>
            {t(
              'import.decryptBackupDesc',
              'Enter the passphrase used when creating this encrypted backup.',
            )}
          </span>
        </div>

        {error && (
          <div className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium">
            {error}
          </div>
        )}

        <Input
          type="password"
          label={t('settings.backupPassphrase', 'Backup Passphrase')}
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          required
        />

        <div className="flex justify-end gap-3 pt-3 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" isLoading={isDecrypting}>
            {t('import.decryptAndRestore', 'Decrypt & Restore')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
