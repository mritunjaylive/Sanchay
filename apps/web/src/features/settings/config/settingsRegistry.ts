import type { LucideIcon } from 'lucide-react'
import {
  Bell,
  Database,
  Info,
  ListFilter,
  Palette,
  Shield,
  User,
} from 'lucide-react'

export type SettingsSectionId =
  | 'profile'
  | 'preferences'
  | 'transactions'
  | 'privacy'
  | 'notifications'
  | 'data'
  | 'about'

export interface SettingsVisibilityContext {
  isAndroid: boolean
  isAdmin: boolean
  hasPin: boolean
  isBiometricSupported: boolean
  changeEmailEnabled: boolean
  folderBackupSupported: boolean
  hasEmailPassword: boolean
  isOnline: boolean
  dailyReminderEnabled?: boolean
}

export interface SettingsRowDef {
  id: string
  section: SettingsSectionId
  /** Optional sub-page slug (`?tab=<section>&sub=<subPage>`). */
  subPage?: string
  labelKey: string
  defaultLabel: string
  keywords: string
  /** If omitted, row is always visible. Hidden rows are omitted from both UI and search. */
  visible?: (ctx: SettingsVisibilityContext) => boolean
}

export const SECTION_ICON_CLASS: Record<SettingsSectionId, string> = {
  profile: 'text-settings-profile',
  preferences: 'text-settings-preferences',
  transactions: 'text-settings-transactions',
  privacy: 'text-settings-privacy',
  notifications: 'text-settings-notifications',
  data: 'text-settings-data',
  about: 'text-settings-about',
}

export interface SettingsSectionDef {
  id: SettingsSectionId
  labelKey: string
  defaultLabel: string
  descriptionKey: string
  defaultDescription: string
  icon: LucideIcon
  visible?: (ctx: SettingsVisibilityContext) => boolean
  rows: SettingsRowDef[]
}

const VALID_SECTION_IDS = new Set<SettingsSectionId>([
  'profile',
  'preferences',
  'transactions',
  'privacy',
  'notifications',
  'data',
  'about',
])

/**
 * Maps both current section IDs and legacy `?tab=` params (`basic`, `advanced`,
 * `security`, `data`, `about`) onto the redesigned section IDs.
 */
export function resolveSettingsSection(rawTab: string | null): SettingsSectionId | null {
  if (!rawTab) return null
  switch (rawTab) {
    case 'basic':
      return 'preferences'
    case 'advanced':
      return 'transactions'
    case 'security':
      return 'privacy'
    case 'data':
      return 'data'
    case 'about':
      return 'about'
    default:
      return VALID_SECTION_IDS.has(rawTab as SettingsSectionId)
        ? (rawTab as SettingsSectionId)
        : null
  }
}

/**
 * Single authoritative registry for Settings sections and rows.
 * Visibility rules drive both rendering and search so hidden/flagged-off
 * features never leave gaps or show up in search results.
 */
export const SETTINGS_REGISTRY: SettingsSectionDef[] = [
  {
    id: 'profile',
    labelKey: 'settings.sectionProfile',
    defaultLabel: 'Profile',
    descriptionKey: 'settings.sectionProfileDesc',
    defaultDescription: 'Photo, name, username, email, password, and account',
    icon: User,
    rows: [
      {
        id: 'profile-photo',
        section: 'profile',
        subPage: 'photo',
        labelKey: 'profile.uploadPhoto',
        defaultLabel: 'Profile photo',
        keywords: 'photo picture avatar image upload remove profile',
      },
      {
        id: 'profile-name',
        section: 'profile',
        subPage: 'name',
        labelKey: 'profile.fullName',
        defaultLabel: 'Full name',
        keywords: 'name display full profile',
      },
      {
        id: 'profile-username',
        section: 'profile',
        subPage: 'username',
        labelKey: 'profile.usernameLabel',
        defaultLabel: 'Username',
        keywords: 'username handle @ find user lookup claim change',
      },
      {
        id: 'profile-email',
        section: 'profile',
        labelKey: 'auth.email',
        defaultLabel: 'Email address',
        keywords: 'email address account',
      },
      {
        id: 'profile-change-email',
        section: 'profile',
        labelKey: 'profile.changeEmailBtn',
        defaultLabel: 'Change email',
        keywords: 'change email update address',
        visible: (ctx) => ctx.changeEmailEnabled,
      },
      {
        id: 'profile-password',
        section: 'profile',
        labelKey: 'auth.password',
        defaultLabel: 'Password',
        keywords: 'password change set login security',
      },
      {
        id: 'profile-sign-out',
        section: 'profile',
        labelKey: 'settings.signOut',
        defaultLabel: 'Sign Out',
        keywords: 'sign out logout exit device',
      },
      {
        id: 'profile-delete-account',
        section: 'profile',
        labelKey: 'settings.deleteAccount',
        defaultLabel: 'Delete Account',
        keywords: 'delete account erase permanently remove close',
      },
    ],
  },
  {
    id: 'preferences',
    labelKey: 'settings.sectionPreferences',
    defaultLabel: 'Preferences',
    descriptionKey: 'settings.sectionPreferencesDesc',
    defaultDescription: 'Theme, accent, language, currency, and month start',
    icon: Palette,
    rows: [
      {
        id: 'pref-theme',
        section: 'preferences',
        subPage: 'theme',
        labelKey: 'settings.appearance',
        defaultLabel: 'Appearance & Theme',
        keywords: 'theme appearance dark light system mode',
      },
      {
        id: 'pref-accent',
        section: 'preferences',
        subPage: 'accent',
        labelKey: 'settings.brandAccent',
        defaultLabel: 'Brand Accent',
        keywords: 'accent color brand custom hex',
      },
      {
        id: 'pref-glass',
        section: 'preferences',
        subPage: 'glass',
        labelKey: 'settings.glassTitle',
        defaultLabel: 'Glass & Translucency',
        keywords: 'glass translucency transparency blur opacity frosted background',
      },
      {
        id: 'pref-text-size',
        section: 'preferences',
        subPage: 'text-size',
        labelKey: 'settings.textSize',
        defaultLabel: 'Text Size',
        keywords: 'text size font scale readability zoom large',
      },
      {
        id: 'pref-language',
        section: 'preferences',
        subPage: 'language',
        labelKey: 'settings.language',
        defaultLabel: 'App Language',
        keywords: 'language hindi english locale',
      },
      {
        id: 'pref-currency',
        section: 'preferences',
        subPage: 'currency',
        labelKey: 'settings.baseCurrency',
        defaultLabel: 'Base Currency',
        keywords: 'currency inr usd eur gbp aed base',
      },
      {
        id: 'pref-start-screen',
        section: 'preferences',
        subPage: 'start-screen',
        labelKey: 'settings.startScreen',
        defaultLabel: 'Start Screen',
        keywords: 'start screen launch daily home calendar',
      },
      {
        id: 'pref-month-start',
        section: 'preferences',
        subPage: 'month-start',
        labelKey: 'settings.monthStartDay',
        defaultLabel: 'Month Start Day',
        keywords: 'month start day salary cycle billing reporting',
      },
      {
        id: 'pref-market-value',
        section: 'preferences',
        labelKey: 'settings.useMarketValueInNetWorth',
        defaultLabel: 'Use Current Value in Net Worth',
        keywords: 'net worth investment market value assets liabilities current',
      },
      {
        id: 'pref-animations',
        section: 'preferences',
        labelKey: 'settings.animationsEnabled',
        defaultLabel: 'Animations & Motion',
        keywords: 'animation motion reduced performance battery',
      },
    ],
  },
  {
    id: 'transactions',
    labelKey: 'settings.sectionTransactions',
    defaultLabel: 'Transactions',
    descriptionKey: 'settings.sectionTransactionsDesc',
    defaultDescription: 'Categories, rules, tags, and entry workflow',
    icon: ListFilter,
    rows: [
      {
        id: 'tx-categories',
        section: 'transactions',
        labelKey: 'settings.categoryRepeatSection',
        defaultLabel: 'Categories & Tags',
        keywords: 'category categories income expense transfer tags',
      },
      {
        id: 'tx-subcategories',
        section: 'transactions',
        labelKey: 'settings.subcategorySetting',
        defaultLabel: 'Subcategories',
        keywords: 'subcategory subcategories child parent category',
      },
      {
        id: 'tx-rules',
        section: 'transactions',
        labelKey: 'rules.title',
        defaultLabel: 'Auto-Categorization Rules',
        keywords: 'rules auto categorization pattern matching payee',
      },
      {
        id: 'tx-input-order',
        section: 'transactions',
        subPage: 'input-order',
        labelKey: 'settings.inputOrder',
        defaultLabel: 'Input Order',
        keywords: 'input order amount first category first entry',
      },
      {
        id: 'tx-time-mode',
        section: 'transactions',
        subPage: 'time-mode',
        labelKey: 'settings.timeInputMode',
        defaultLabel: 'Time Input Display',
        keywords: 'time picker timestamp display',
      },
      {
        id: 'tx-show-desc',
        section: 'transactions',
        labelKey: 'settings.showDescriptionInList',
        defaultLabel: 'Show Description in Ledger',
        keywords: 'description note ledger list',
      },
      {
        id: 'tx-autocomplete',
        section: 'transactions',
        labelKey: 'settings.autocompleteEnabled',
        defaultLabel: 'Payee Autocomplete',
        keywords: 'autocomplete payee suggest',
      },
      {
        id: 'tx-swipe',
        section: 'transactions',
        labelKey: 'settings.swipeActionsEnabled',
        defaultLabel: 'Transaction Swipe Gestures',
        keywords: 'swipe gesture delete edit duplicate',
      },
    ],
  },
  {
    id: 'privacy',
    labelKey: 'settings.privacy',
    defaultLabel: 'Privacy & Security',
    descriptionKey: 'settings.sectionPrivacyDesc',
    defaultDescription: 'App lock, biometrics, hidden amounts, and sessions',
    icon: Shield,
    rows: [
      {
        id: 'sec-hide-balances',
        section: 'privacy',
        labelKey: 'settings.hideBalances',
        defaultLabel: 'Hide Account Balances',
        keywords: 'hide mask amounts balances dots privacy',
      },
      {
        id: 'sec-pin-lock',
        section: 'privacy',
        labelKey: 'settings.pinLock',
        defaultLabel: 'PIN App Lock',
        keywords: 'pin app lock security screen code',
      },
      {
        id: 'sec-auto-lock',
        section: 'privacy',
        subPage: 'auto-lock',
        labelKey: 'settings.autoLockTimeout',
        defaultLabel: 'Auto-Lock Grace Period',
        keywords: 'auto lock timeout grace period minutes',
        visible: (ctx) => ctx.hasPin,
      },
      {
        id: 'sec-biometric',
        section: 'privacy',
        labelKey: 'settings.biometricLock',
        defaultLabel: 'Biometric Unlock',
        keywords: 'biometric fingerprint face unlock',
        visible: (ctx) => ctx.hasPin && ctx.isBiometricSupported,
      },
      {
        id: 'sec-sign-out-all',
        section: 'privacy',
        labelKey: 'settings.signOutAll',
        defaultLabel: 'Sign Out Everywhere',
        keywords: 'sign out everywhere all devices sessions logout',
      },
    ],
  },
  {
    id: 'notifications',
    labelKey: 'settings.notifications',
    defaultLabel: 'Notifications',
    descriptionKey: 'settings.sectionNotificationsDesc',
    defaultDescription: 'Daily, bill, backup, and reconciliation reminders',
    icon: Bell,
    rows: [
      {
        id: 'notif-daily',
        section: 'notifications',
        labelKey: 'settings.dailyReminderTitle',
        defaultLabel: 'Daily Expense Reminder',
        keywords: 'daily reminder notification push expense time',
      },
      {
        id: 'notif-reminder-time',
        section: 'notifications',
        subPage: 'reminder-time',
        labelKey: 'settings.reminderTimeRowLabel',
        defaultLabel: 'Reminder time',
        keywords: 'reminder time clock schedule daily',
        visible: (ctx) => Boolean(ctx.dailyReminderEnabled),
      },
      {
        id: 'notif-bills',
        section: 'notifications',
        labelKey: 'settings.billAlertsTitle',
        defaultLabel: 'Bill, Card & EMI Alerts',
        keywords: 'bill card emi alerts due date reminder android',
        visible: (ctx) => ctx.isAndroid,
      },
      {
        id: 'notif-backup',
        section: 'notifications',
        subPage: 'backup-reminder',
        labelKey: 'settings.backupReminderTitle',
        defaultLabel: 'Scheduled Backup Reminder',
        keywords: 'backup reminder schedule overdue days',
      },
      {
        id: 'notif-reconcile',
        section: 'notifications',
        subPage: 'reconcile-reminder',
        labelKey: 'settings.reconcileReminderTitle',
        defaultLabel: 'Reconciliation Reminder',
        keywords: 'reconcile reconciliation reminder balance statement',
      },
    ],
  },
  {
    id: 'data',
    labelKey: 'settings.syncAndData',
    defaultLabel: 'Data & Sync',
    descriptionKey: 'settings.sectionDataDesc',
    defaultDescription: 'Sync, backup, restore, import, export, and trash',
    icon: Database,
    rows: [
      {
        id: 'data-sync',
        section: 'data',
        labelKey: 'settings.syncStatus',
        defaultLabel: 'Sync Status',
        keywords: 'sync status cloud now pending',
      },
      {
        id: 'data-receipts',
        section: 'data',
        labelKey: 'settings.syncReceiptPhotos',
        defaultLabel: 'Sync Receipt Photos to Cloud',
        keywords: 'receipt photos images cloud sync',
      },
      {
        id: 'data-backup',
        section: 'data',
        subPage: 'backup',
        labelKey: 'settings.backupAndRestore',
        defaultLabel: 'Backup & Restore',
        keywords: 'backup restore encrypted json sanchay.enc auto folder',
      },
      {
        id: 'data-auto-backup',
        section: 'data',
        labelKey: 'autoBackup.title',
        defaultLabel: 'Automatic Encrypted Folder Backup',
        keywords: 'auto automatic folder backup schedule prune',
        visible: (ctx) => ctx.folderBackupSupported,
      },
      {
        id: 'data-import',
        section: 'data',
        labelKey: 'settings.importDataTitle',
        defaultLabel: 'Import Data',
        keywords: 'import csv pdf statement mmbak sqlite iou backup',
      },
      {
        id: 'data-export',
        section: 'data',
        labelKey: 'export.title',
        defaultLabel: 'Export Data',
        keywords: 'export csv xlsx excel pdf tsv download',
      },
      {
        id: 'data-duplicates',
        section: 'data',
        labelKey: 'transactions.duplicateScannerTitle',
        defaultLabel: 'Duplicate Transaction Detector',
        keywords: 'duplicate scanner cleanup matching',
      },
      {
        id: 'data-trash',
        section: 'data',
        labelKey: 'transactions.recentlyDeleted',
        defaultLabel: 'Recently deleted',
        keywords: 'trash recently deleted restore purge bin',
      },
    ],
  },
  {
    id: 'about',
    labelKey: 'settings.about',
    defaultLabel: 'About',
    descriptionKey: 'settings.sectionAboutDesc',
    defaultDescription: 'Version, help, privacy policy, support, and diagnostics',
    icon: Info,
    rows: [
      {
        id: 'about-version',
        section: 'about',
        labelKey: 'settings.about',
        defaultLabel: 'About Sanchay',
        keywords: 'about version logo sanchay developer',
      },
      {
        id: 'about-help',
        section: 'about',
        labelKey: 'settings.helpGuideTitle',
        defaultLabel: 'Help & FAQ',
        keywords: 'help faq guide support tickets',
      },
      {
        id: 'about-privacy',
        section: 'about',
        labelKey: 'settings.aboutPrivacyPolicy',
        defaultLabel: 'Privacy policy',
        keywords: 'privacy policy legal terms',
      },
      {
        id: 'about-contact',
        section: 'about',
        labelKey: 'settings.aboutContactSupport',
        defaultLabel: 'Contact support',
        keywords: 'contact support email sanchay@mritunjaylive.in',
      },
      {
        id: 'about-diagnostics',
        section: 'about',
        labelKey: 'settings.syncDiagnosticsTitle',
        defaultLabel: 'Sync Diagnostics',
        keywords: 'diagnostics sync queue outbox debug error advanced',
      },
    ],
  },
]

export function getVisibleSettingsSections(
  ctx: SettingsVisibilityContext,
): SettingsSectionDef[] {
  return SETTINGS_REGISTRY.filter((sec) => (sec.visible ? sec.visible(ctx) : true)).map((sec) => ({
    ...sec,
    rows: sec.rows.filter((row) => (row.visible ? row.visible(ctx) : true)),
  }))
}

export function getVisibleRowIdsForQuery(
  ctx: SettingsVisibilityContext,
  query: string,
  translatedLabel?: (row: SettingsRowDef) => string,
): Set<string> {
  const q = query.trim().toLowerCase()
  const matched = new Set<string>()
  for (const sec of getVisibleSettingsSections(ctx)) {
    for (const row of sec.rows) {
      if (!q) {
        matched.add(row.id)
        continue
      }
      const label = translatedLabel ? translatedLabel(row).toLowerCase() : row.defaultLabel.toLowerCase()
      const secText = sec.defaultLabel.toLowerCase()
      if (
        row.keywords.toLowerCase().includes(q) ||
        label.includes(q) ||
        secText.includes(q)
      ) {
        matched.add(row.id)
      }
    }
  }
  return matched
}

/**
 * Returns true only when `sub` matches a visible sub-page row under `section`
 * for the current visibility context (prevents opening hidden/unavailable sub-pages via URL).
 */
export function isSubPageAllowed(
  section: SettingsSectionId,
  sub: string,
  ctx: SettingsVisibilityContext,
): boolean {
  const sec = getVisibleSettingsSections(ctx).find((s) => s.id === section)
  if (!sec) return false
  return sec.rows.some((row) => row.subPage === sub)
}
