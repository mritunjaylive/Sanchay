import React from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Activity,
  ChevronRight,
  HelpCircle,
  Mail,
  Shield,
} from 'lucide-react'
import { Badge, BrandName, Card, Logo } from '../../../ui'
import { SettingsRow } from '../components/SettingsRow'

export interface AboutSectionProps {
  visibleRowIds: Set<string>
  appVersion: string
  onOpenDiagnostics: () => void
}

export function AboutSection({
  visibleRowIds,
  appVersion,
  onOpenDiagnostics,
}: AboutSectionProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const showVersion = visibleRowIds.has('about-version')
  const showHelp = visibleRowIds.has('about-help')
  const showPrivacy = visibleRowIds.has('about-privacy')
  const showContact = visibleRowIds.has('about-contact')
  const showDiagnostics = visibleRowIds.has('about-diagnostics')

  if (!showVersion && !showHelp && !showPrivacy && !showContact && !showDiagnostics) {
    return null
  }

  return (
    <div className="space-y-4">
      {(showVersion || showHelp || showPrivacy || showContact) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showVersion && (
            <div className="flex flex-col items-center justify-center py-6 px-4 text-center space-y-2">
              <Logo size={48} className="rounded-xl" />
              <div className="flex items-center gap-2">
                <BrandName className="text-2xl text-text" />
                <Badge variant="neutral" size="sm" className="font-mono text-xs">
                  v{appVersion}
                </Badge>
              </div>
              <p className="text-xs text-text-muted max-w-sm leading-relaxed">
                {t(
                  'settings.aboutTagline',
                  "Track spending, budgets and dues. Works offline and syncs when you're back online.",
                )}
              </p>
            </div>
          )}

          {showHelp && (
            <SettingsRow
              icon={<HelpCircle size={16} />}
              label={t('settings.helpGuideTitle', 'Help & FAQ')}
              onClick={() => navigate('/help')}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            />
          )}

          {showPrivacy && (
            <SettingsRow
              icon={<Shield size={16} />}
              label={t('settings.aboutPrivacyPolicy', 'Privacy policy')}
              onClick={() => navigate('/help?tab=privacy')}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            />
          )}

          {showContact && (
            <SettingsRow
              icon={<Mail size={16} />}
              label={t('settings.aboutContactSupport', 'Contact support')}
              value="sanchay@mritunjaylive.in"
              action={
                <a
                  href="mailto:sanchay@mritunjaylive.in"
                  className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[34px] px-3 rounded-lg border border-border text-xs font-medium text-primary hover:bg-primary/10 transition-colors whitespace-nowrap"
                >
                  {t('common.open', 'Open')}
                </a>
              }
            />
          )}

          {showVersion && (
            <div className="px-4 py-3 text-center text-xs text-text-muted">
              {t('settings.aboutFooter', 'Made by Mritunjay Pandey · mritunjaylive.in')}
            </div>
          )}
        </Card>
      )}

      {showDiagnostics && (
        <Card className="rounded-[16px] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border/60 bg-surface/50">
            <h3 className="text-xs font-semibold text-text-muted">
              {t('settings.aboutAdvanced', 'Advanced')}
            </h3>
          </div>
          <SettingsRow
            icon={<Activity size={16} />}
            label={t('settings.syncDiagnosticsTitle', 'Sync Diagnostics')}
            info={t(
              'settings.syncDiagnosticsDesc',
              'Inspect queued local mutations, failed retries, and sync state',
            )}
            onClick={onOpenDiagnostics}
            action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
          />
        </Card>
      )}
    </div>
  )
}
