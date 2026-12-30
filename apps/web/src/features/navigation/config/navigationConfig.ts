import type { LucideIcon } from 'lucide-react'
import {
  ArrowLeftRight,
  BarChart2,
  Database,
  FolderKanban,
  HelpCircle,
  Home,
  Settings,
  Target,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react'
import type { StartScreen } from '../../settings/stores/settingsStore'

export interface NavItem {
  to: string
  titleKey: string
  defaultLabel: string
  icon: LucideIcon
  hint?: string
  hintKey?: string
  matchFn?: (pathname: string, startScreen?: StartScreen, search?: string) => boolean
}

export function isHomeRoute(pathname: string, startScreen: StartScreen = 'daily'): boolean {
  return pathname === '/home' || (pathname === '/' && startScreen === 'home')
}

export function isActivityActive(pathname: string, startScreen: StartScreen = 'daily'): boolean {
  return (
    (pathname === '/' && startScreen !== 'home') ||
    pathname.startsWith('/transactions') ||
    pathname === '/calendar'
  )
}

export function isPlanActive(pathname: string): boolean {
  return (
    pathname.startsWith('/budgets') ||
    pathname.startsWith('/bills') ||
    pathname.startsWith('/goals') ||
    pathname.startsWith('/loans')
  )
}

export function isInsightsActive(pathname: string): boolean {
  return pathname.startsWith('/reports')
}

export function isAccountsActive(pathname: string): boolean {
  return pathname.startsWith('/accounts')
}

export function isDataBackupActive(
  pathname: string,
  _startScreen: StartScreen = 'daily',
  search = '',
): boolean {
  if (!pathname.startsWith('/settings')) return false
  return new URLSearchParams(search).get('tab') === 'data'
}

export function isSettingsActive(
  pathname: string,
  _startScreen: StartScreen = 'daily',
  search = '',
): boolean {
  if (pathname.startsWith('/settings')) {
    return new URLSearchParams(search).get('tab') !== 'data'
  }
  return pathname.startsWith('/categories') || pathname === '/help'
}

export const PRIMARY_NAV: NavItem[] = [
  {
    to: '/home',
    titleKey: 'nav.home',
    defaultLabel: 'Home',
    icon: Home,
    matchFn: isHomeRoute,
  },
  {
    to: '/transactions',
    titleKey: 'nav.daily',
    defaultLabel: 'Daily',
    icon: ArrowLeftRight,
    matchFn: isActivityActive,
  },
  {
    to: '/accounts',
    titleKey: 'nav.accounts',
    defaultLabel: 'Accounts',
    icon: Wallet,
    matchFn: isAccountsActive,
  },
  {
    to: '/people',
    titleKey: 'nav.people',
    defaultLabel: 'People & IOUs',
    icon: Users,
  },
  {
    to: '/budgets',
    titleKey: 'nav.budgetLabel',
    defaultLabel: 'Budget',
    icon: Target,
    hintKey: 'nav.budgetHint',
    hint: 'Budgets, Bills, Goals, Loans',
    matchFn: isPlanActive,
  },
  {
    to: '/reports/summary',
    titleKey: 'nav.stats',
    defaultLabel: 'Stats',
    icon: BarChart2,
    matchFn: isInsightsActive,
  },
]

export const TOOLS_NAV: NavItem[] = [
  {
    to: '/settings?tab=data',
    titleKey: 'nav.dataBackup',
    defaultLabel: 'Data & Backup',
    icon: Database,
    matchFn: isDataBackupActive,
  },
  {
    to: '/settings',
    titleKey: 'nav.settings',
    defaultLabel: 'Settings',
    icon: Settings,
    matchFn: isSettingsActive,
  },
  {
    to: '/help',
    titleKey: 'nav.help',
    defaultLabel: 'Help & Support',
    icon: HelpCircle,
  },
]

const MOBILE_BOTTOM_TAB_PATHS = [
  '/home',
  '/reports/summary',
  '/accounts',
] as const

export const MOBILE_BOTTOM_TAB_PATH_SET = new Set<string>(MOBILE_BOTTOM_TAB_PATHS)

/** Primary links surfaced in the phone (<768px) More sheet. */
export const MOBILE_MORE_PRIMARY_NAV: NavItem[] = [
  PRIMARY_NAV.find((item) => item.to === '/budgets')!,
  PRIMARY_NAV.find((item) => item.to === '/people')!,
  TOOLS_NAV.find((item) => item.to === '/settings')!,
]

/** Secondary tools surfaced in the phone (<768px) More sheet so nothing from the drawer is lost. */
export const MOBILE_MORE_TOOLS_NAV: NavItem[] = [
  PRIMARY_NAV.find((item) => item.to === '/transactions')!,
  TOOLS_NAV.find((item) => item.to === '/settings?tab=data')!,
  {
    to: '/categories',
    titleKey: 'nav.categories',
    defaultLabel: 'Categories',
    icon: FolderKanban,
  },
  {
    to: '/transactions/trash',
    titleKey: 'nav.trash',
    defaultLabel: 'Recently deleted',
    icon: Trash2,
  },
  TOOLS_NAV.find((item) => item.to === '/help')!,
]

/** Extra tools surfaced in the phone/tablet drawer so secondary pages remain 1 tap away. */
export const MOBILE_DRAWER_EXTRA_TOOLS: NavItem[] = [
  {
    to: '/categories',
    titleKey: 'nav.categories',
    defaultLabel: 'Categories',
    icon: FolderKanban,
  },
  {
    to: '/transactions/trash',
    titleKey: 'nav.trash',
    defaultLabel: 'Recently deleted',
    icon: Trash2,
  },
]

export const MOBILE_BOTTOM_TABS: NavItem[] = MOBILE_BOTTOM_TAB_PATHS.map((path) => {
  const found = PRIMARY_NAV.find((item) => item.to === path)
  if (!found) {
    throw new Error(`Missing primary nav item for mobile tab: ${path}`)
  }
  return found
})

export function getMobileSwipePaths(startScreen: StartScreen): string[] {
  return MOBILE_BOTTOM_TABS.map((tab) =>
    tab.to === '/home' && startScreen === 'home' ? '/' : tab.to,
  )
}
