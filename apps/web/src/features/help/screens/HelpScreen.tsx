import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '../../auth/stores/authStore'
import { Page, PageHeader, Card, CardTitle, Logo, BrandName, Avatar } from '../../../ui'
import { HelpCircle, Shield, FileText, Info, ChevronDown, ChevronUp, Github, Globe, Mail, ArrowLeft, MessageSquare } from 'lucide-react'
import { SupportTickets } from '../components/SupportTickets'

type HelpTab = 'faq' | 'support' | 'privacy' | 'terms' | 'about'

const VALID_HELP_TABS = new Set<HelpTab>(['faq', 'support', 'privacy', 'terms', 'about'])

export default function HelpScreen() {
  const { t } = useTranslation()
  const session = useAuthStore((s) => s.session)
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') as HelpTab | null
  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.1.0'
  const [activeTab, setActiveTab] = useState<HelpTab>(() =>
    tabParam && VALID_HELP_TABS.has(tabParam) ? tabParam : 'faq',
  )
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0)

  useEffect(() => {
    if (tabParam && VALID_HELP_TABS.has(tabParam) && tabParam !== activeTab) {
      setActiveTab(tabParam)
    }
  }, [tabParam, activeTab])

  const selectTab = (next: HelpTab) => {
    setActiveTab(next)
    setSearchParams((prev) => {
      const updated = new URLSearchParams(prev)
      if (next === 'faq') updated.delete('tab')
      else updated.set('tab', next)
      return updated
    }, { replace: true })
  }

  const faqs = [
    {
      q: 'Does Sanchay work completely offline?',
      a: 'Yes! Sanchay works completely offline, saving your ledger locally on this device. Every transaction, account balance, budget, and report works with zero internet connection. When you reconnect, data synchronizes privately to your cloud account.',
    },
    {
      q: 'How does cloud sync resolve conflicting edits?',
      a: 'Sanchay uses deterministic Last-Write-Wins (LWW) conflict resolution with versioning. Deletes are stored as soft tombstones so no records are accidentally lost across multiple devices.',
    },
    {
      q: 'Are my financial amounts stored accurately?',
      a: 'Absolutely. Sanchay uses minor integer arithmetic (e.g. paise or cents) for all monetary values, completely eliminating floating-point rounding errors and drift in loan calculations.',
    },
    {
      q: 'How do budget rollovers work?',
      a: 'When you enable rollover on a category budget, any unspent funds from the previous month automatically carry forward, increasing your available spending limit for the next period.',
    },
    {
      q: 'Can I export my data anytime?',
      a: 'Yes, your data belongs to you. You can export filtered transactions to CSV at any time, or generate a complete JSON backup under Settings.',
    },
  ]

  return (
    <Page width="narrow" className="space-y-6">
      {!session && (
        <div>
          <Link
            to="/auth/sign-in"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            <ArrowLeft size={14} />
            <span>Back to Sign In</span>
          </Link>
        </div>
      )}
      <PageHeader
        title={t('help.title', 'Help & Information')}
        subtitle="Guides, privacy commitment, and legal terms"
      />

      {/* Tabs */}
      <div className="flex bg-surface-elevated border border-border rounded-xl p-1 overflow-x-auto no-scrollbar">
        {([
          { id: 'faq', label: 'Frequently Asked Questions', icon: HelpCircle },
          { id: 'support', label: 'Support & Tickets', icon: MessageSquare },
          { id: 'privacy', label: 'Privacy Policy', icon: Shield },
          { id: 'terms', label: 'Terms of Service', icon: FileText },
          { id: 'about', label: 'About Sanchay', icon: Info },
        ] as const).map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-text-muted hover:text-text hover:bg-surface-overlay'
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {activeTab === 'support' && <SupportTickets />}

      {activeTab === 'faq' && (
        <div className="space-y-4">
          <Card className="divide-y divide-border/50 p-2">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx
              return (
                <div key={idx} className="p-3">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between text-left font-semibold text-sm text-text"
                  >
                    <span>{faq.q}</span>
                    {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                  {isOpen && (
                    <p className="mt-2 text-xs text-text-muted leading-relaxed animate-in fade-in duration-150">
                      {faq.a}
                    </p>
                  )}
                </div>
              )
            })}
          </Card>

          <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-text">Contact Sanchay</h4>
              <p className="text-xs text-text-muted">
                Questions, feedback, or support for Sanchay? Email our project team directly.
              </p>
            </div>
            <a
              href="mailto:sanchay@mritunjaylive.in"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-elevated hover:bg-surface-overlay border border-border text-xs font-semibold text-text transition-colors shrink-0"
            >
              <Mail size={14} className="text-primary" />
              <span>sanchay@mritunjaylive.in</span>
            </a>
          </Card>
        </div>
      )}

      {activeTab === 'privacy' && (
        <Card className="p-6 space-y-4 text-xs text-text-muted leading-relaxed">
          <CardTitle className="text-base text-text">Privacy Policy</CardTitle>
          <p>
            Your financial privacy is our highest priority. Sanchay is designed to collect the minimum necessary data to provide offline-first personal financial management and cloud synchronization.
          </p>
          <h4 className="font-bold text-text text-sm pt-2">1. No Third-Party Trackers</h4>
          <p>
            We do not embed third-party advertising SDKs, behavioral analytics, or marketing trackers. Your transactions, notes, payees, and account balances remain strictly private.
          </p>
          <h4 className="font-bold text-text text-sm pt-2">2. Data Security & Storage</h4>
          <p>
            All network communication with our servers is encrypted using HTTPS / TLS. Row Level Security (RLS) is enforced in our database so that only your authenticated account can ever access your records.
          </p>
          <h4 className="font-bold text-text text-sm pt-2">3. Full Data Portability and Deletion</h4>
          <p>
            You can download all your data at any time via Settings. If you choose to delete your account, all your records and files are irreversibly deleted from our database. Only a normalized record of any previously claimed username is retained to prevent someone else from reusing it and impersonating you; your email, name, and account link are removed.
          </p>
        </Card>
      )}

      {activeTab === 'terms' && (
        <Card className="p-6 space-y-4 text-xs text-text-muted leading-relaxed">
          <CardTitle className="text-base text-text">Terms of Service</CardTitle>
          <p>
            By using Sanchay, you agree to these standard terms. Sanchay is provided for personal budgeting and bookkeeping purposes.
          </p>
          <h4 className="font-bold text-text text-sm pt-2">1. Personal Use</h4>
          <p>
            Sanchay is a self-directed personal finance tool. It is not an automated tax advisor or certified financial planning authority. You remain responsible for verifying accuracy against official financial institution statements.
          </p>
          <h4 className="font-bold text-text text-sm pt-2">2. Service Availability</h4>
          <p>
            While Sanchay functions 100% offline, cloud sync availability depends on network connectivity and server maintenance.
          </p>
        </Card>
      )}

      {activeTab === 'about' && (
        <Card className="p-6 text-center space-y-3">
          <div className="flex justify-center mx-auto mb-2">
            <Logo size={56} className="shadow-md rounded-2xl" />
          </div>
          <h3 className="text-2xl font-bold text-text">
            <BrandName />
          </h3>
          <p className="text-xs text-text-muted max-w-md mx-auto">
            An offline-first, open-standard personal finance PWA designed for lightning-fast money tracking, smart budget rollover, and clean privacy.
          </p>
          <div className="pt-4 text-xs text-text-muted border-t border-border/50">
            Version {appVersion} • Private offline-first ledger with optional cloud sync
          </div>

          {/* Project Contact */}
          <div className="pt-5 border-t border-border text-left">
            <h4 className="text-xs font-semibold text-text-muted mb-3">
              Project Contact
            </h4>
            <div className="p-4 rounded-2xl bg-surface border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h5 className="font-semibold text-sm text-text">Sanchay Support &amp; Inquiries</h5>
                <p className="text-xs text-text-muted">Official project email for Sanchay help and feedback</p>
              </div>
              <a
                href="mailto:sanchay@mritunjaylive.in"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-overlay border border-border text-xs text-text font-medium transition-colors shrink-0"
              >
                <Mail size={14} className="text-primary" />
                <span>sanchay@mritunjaylive.in</span>
              </a>
            </div>
          </div>

          {/* Developer & Creator Details */}
          <div className="pt-6 border-t border-border text-left">
            <h4 className="text-xs font-semibold text-text-muted mb-3">
              Developer & Creator
            </h4>
            <div className="p-4 rounded-2xl bg-surface border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Avatar name="Mritunjay Pandey" size="md" className="ring-2 ring-primary/40" />
                <div>
                  <h5 className="font-bold text-base text-text">Mritunjay Pandey</h5>
                  <p className="text-xs text-text-muted">Creator of Sanchay</p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap text-xs">
                <a
                  href="https://github.com/mritunjaylive"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-overlay border border-border text-text font-medium transition-colors"
                >
                  <Github size={14} className="text-primary" />
                  <span>@mritunjaylive</span>
                </a>
                <a
                  href="https://mritunjaylive.in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-overlay border border-border text-text font-medium transition-colors"
                >
                  <Globe size={14} className="text-primary" />
                  <span>mritunjaylive.in</span>
                </a>
                <a
                  href="mailto:mritunjay@mritunjaylive.in"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-overlay border border-border text-text font-medium transition-colors"
                >
                  <Mail size={14} className="text-primary" />
                  <span>mritunjay@mritunjaylive.in</span>
                </a>
              </div>
            </div>
          </div>
        </Card>
      )}
    </Page>
  )
}
