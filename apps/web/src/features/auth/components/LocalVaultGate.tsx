import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import {
  createLocalVault,
  getLocalVaultConfig,
  isLocalVaultUnlocked,
  markLocalVaultMigrationComplete,
  migrateLegacyRecords,
  recoverLocalVault,
  replaceLocalVaultCredentials,
  saveLocalVaultConfig,
  unlockLocalVault,
  type LocalVaultConfig,
} from '../../../db/localVault'
import { BACKUP_MIN_PASSPHRASE_LENGTH } from '../../../lib/crypto'
import { Button, Input, Logo } from '../../../ui'

type VaultStep = 'loading' | 'setup' | 'unlock' | 'recover' | 'reset' | 'save-key' | 'migrate' | 'open' | 'error'

interface RecoveryStage {
  config: LocalVaultConfig
  recoveryKey: string
}

export function LocalVaultGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [step, setStep] = useState<VaultStep>('loading')
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [recoveryKey, setRecoveryKey] = useState('')
  const [recoveryStage, setRecoveryStage] = useState<RecoveryStage | null>(null)
  const [hasDownloadedRecoveryKey, setHasDownloadedRecoveryKey] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    try {
      const config = getLocalVaultConfig()
      if (!config) {
        setStep('setup')
      } else if (isLocalVaultUnlocked()) {
        setStep(config.migrationComplete ? 'open' : 'migrate')
      } else {
        setStep('unlock')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setStep('error')
    }
  }, [])

  if (step === 'open') return children

  if (step === 'error') {
    return (
      <VaultShell>
        <h1 className="text-xl font-bold">{t('vault.configErrorTitle', 'Vault setup needs attention')}</h1>
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
        <p className="text-sm text-text-muted">
          {t('vault.configErrorDesc', 'Your local database has not been opened or erased. Contact support before clearing browser data.')}
        </p>
      </VaultShell>
    )
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setIsBusy(true)
    try {
      if (step === 'setup') {
        if (passphrase !== confirmPassphrase) throw new Error(t('vault.passphraseMismatch', 'Passphrases do not match.'))
        const created = await createLocalVault(passphrase)
        setPassphrase('')
        setConfirmPassphrase('')
        setRecoveryStage({ config: created.config, recoveryKey: created.recoveryKey })
        setStep('save-key')
      } else if (step === 'unlock') {
        const config = await unlockLocalVault(passphrase)
        setPassphrase('')
        setStep(config.migrationComplete ? 'open' : 'migrate')
      } else if (step === 'recover') {
        await recoverLocalVault(recoveryKey)
        setRecoveryKey('')
        setStep('reset')
      } else if (step === 'reset') {
        if (passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH) {
          throw new Error(
            t('vault.passphraseTooShort', {
              count: BACKUP_MIN_PASSPHRASE_LENGTH,
              defaultValue: `Use at least ${BACKUP_MIN_PASSPHRASE_LENGTH} characters.`,
            }),
          )
        }
        if (passphrase !== confirmPassphrase) throw new Error(t('vault.passphraseMismatch', 'Passphrases do not match.'))
        const replacement = await replaceLocalVaultCredentials(passphrase)
        setPassphrase('')
        setConfirmPassphrase('')
        setRecoveryStage(replacement)
        setStep('save-key')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setIsBusy(false)
    }
  }

  const downloadRecoveryKey = () => {
    if (!recoveryStage) return
    const contents = [
      'Sanchay local vault recovery key',
      '',
      recoveryStage.recoveryKey,
      '',
      'Keep this key in a private, secure place. Anyone with this key can decrypt your local Sanchay data.',
    ].join('\n')
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'Sanchay-Recovery-Key.txt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setHasDownloadedRecoveryKey(true)
  }

  const saveRecoveryAndContinue = () => {
    if (!recoveryStage || !hasDownloadedRecoveryKey) return
    try {
      saveLocalVaultConfig(recoveryStage.config)
      const migrationComplete = recoveryStage.config.migrationComplete
      setRecoveryStage(null)
      setHasDownloadedRecoveryKey(false)
      setStep(migrationComplete ? 'open' : 'migrate')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const migrate = async () => {
    setError(null)
    setIsBusy(true)
    try {
      await db.open()
      await migrateLegacyRecords(
        db.tables.map((table) => ({
          table,
          schema: db.core.table(table.name).schema,
        })),
      )
      markLocalVaultMigrationComplete()
      setStep('open')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setIsBusy(false)
    }
  }

  if (step === 'loading') {
    return <VaultShell>{t('vault.loading', 'Preparing secure local storage…')}</VaultShell>
  }

  if (step === 'save-key' && recoveryStage) {
    return (
      <VaultShell>
        <h1 className="text-xl font-bold">{t('vault.saveRecoveryTitle', 'Save your recovery key')}</h1>
        <p className="text-sm text-text-muted">
          {t(
            'vault.saveRecoveryDesc',
            'This key is the only way to recover local data if you forget your vault passphrase. It is not stored by Sanchay.',
          )}
        </p>
        <textarea
          aria-label={t('vault.recoveryKeyLabel', 'Recovery key')}
          readOnly
          value={recoveryStage.recoveryKey}
          className="w-full min-h-24 rounded-lg border border-border bg-surface-elevated p-3 text-xs text-text break-all"
        />
        <Button onClick={downloadRecoveryKey} className="w-full">
          {t('vault.downloadRecoveryKey', 'Download recovery key')}
        </Button>
        <Button
          onClick={saveRecoveryAndContinue}
          disabled={!hasDownloadedRecoveryKey}
          variant="outline"
          className="w-full"
        >
          {t('vault.savedRecoveryKey', 'I saved it — continue')}
        </Button>
        {!hasDownloadedRecoveryKey && (
          <p className="text-xs text-text-subtle">
            {t('vault.recoveryRequired', 'Download and safely store the recovery key before continuing.')}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </VaultShell>
    )
  }

  if (step === 'migrate') {
    return (
      <VaultShell>
        <h1 className="text-xl font-bold">{t('vault.migrationTitle', 'Encrypt local data')}</h1>
        <p className="text-sm text-text-muted">
          {t(
            'vault.migrationDesc',
            'Sanchay will encrypt your existing local records before opening the app. Keep this device open until migration finishes.',
          )}
        </p>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button onClick={() => void migrate()} isLoading={isBusy} className="w-full">
          {t('vault.migrateAction', 'Encrypt and continue')}
        </Button>
      </VaultShell>
    )
  }

  const formTitle =
    step === 'setup'
      ? t('vault.setupTitle', 'Protect local data')
      : step === 'recover'
        ? t('vault.recoverTitle', 'Recover your local vault')
        : step === 'reset'
          ? t('vault.resetTitle', 'Set a new vault passphrase')
          : t('vault.unlockTitle', 'Unlock your local vault')

  return (
    <VaultShell>
      <h1 className="text-xl font-bold">{formTitle}</h1>
      <p className="text-sm text-text-muted">
        {step === 'setup'
          ? t(
              'vault.setupDesc',
              'Choose a strong passphrase to encrypt local finance data. You will need it on this device after each restart.',
            )
          : step === 'recover'
            ? t('vault.recoverDesc', 'Enter the recovery key you saved when setting up the vault.')
            : step === 'reset'
              ? t('vault.resetDesc', 'Your recovery key unlocked the vault. Choose a new passphrase and save the replacement recovery key.')
              : t('vault.unlockDesc', 'Enter your passphrase to decrypt and open local data on this device.')}
      </p>
      <form onSubmit={(event) => void submit(event)} className="w-full space-y-3">
        {step === 'recover' ? (
          <Input
            type="password"
            autoComplete="off"
            required
            value={recoveryKey}
            onChange={(event) => setRecoveryKey(event.target.value)}
            placeholder={t('vault.recoveryKeyPlaceholder', 'Recovery key')}
            aria-label={t('vault.recoveryKeyLabel', 'Recovery key')}
          />
        ) : (
          <>
            <Input
              type="password"
              autoComplete={step === 'unlock' ? 'current-password' : 'new-password'}
              minLength={BACKUP_MIN_PASSPHRASE_LENGTH}
              required
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
              placeholder={t('vault.passphrasePlaceholder', 'Vault passphrase')}
              aria-label={t('vault.passphraseLabel', 'Vault passphrase')}
            />
            {(step === 'setup' || step === 'reset') && (
              <Input
                type="password"
                autoComplete="new-password"
                minLength={BACKUP_MIN_PASSPHRASE_LENGTH}
                required
                value={confirmPassphrase}
                onChange={(event) => setConfirmPassphrase(event.target.value)}
                placeholder={t('vault.confirmPassphrasePlaceholder', 'Confirm passphrase')}
                aria-label={t('vault.confirmPassphraseLabel', 'Confirm passphrase')}
              />
            )}
          </>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" isLoading={isBusy} className="w-full">
          {step === 'setup'
            ? t('vault.setupAction', 'Create encrypted vault')
            : step === 'recover'
              ? t('vault.recoverAction', 'Recover vault')
              : step === 'reset'
                ? t('vault.resetAction', 'Replace passphrase')
                : t('vault.unlockAction', 'Unlock')}
        </Button>
      </form>
      {step === 'unlock' && (
        <button
          type="button"
          className="text-sm text-primary underline"
          onClick={() => {
            setError(null)
            setStep('recover')
          }}
        >
          {t('vault.useRecoveryKey', 'Forgot passphrase? Use recovery key')}
        </button>
      )}
      {step === 'recover' && (
        <button
          type="button"
          className="text-sm text-primary underline"
          onClick={() => {
            setError(null)
            setStep('unlock')
          }}
        >
          {t('vault.usePassphrase', 'Use passphrase instead')}
        </button>
      )}
    </VaultShell>
  )
}

function VaultShell({ children }: { children: ReactNode }) {
  return (
    <main className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-surface p-5 text-text">
      <section className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-border bg-surface p-6 text-center shadow-xl">
        <Logo size={52} className="rounded-2xl" />
        {children}
      </section>
    </main>
  )
}
