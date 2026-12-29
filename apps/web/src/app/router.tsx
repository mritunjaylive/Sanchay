import { lazy, Suspense } from 'react'
import { createBrowserRouter, RouterProvider, Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../features/auth/stores/authStore'
import { useSettingsStore } from '../features/settings/stores/settingsStore'
import { AuthShell } from './AuthShell'
import { CardSkeleton, TransactionRowSkeleton } from '../ui/Skeleton'
import { RouteErrorBoundary } from './RouteErrorBoundary'
import { AdminRoute } from '../features/admin/components/AdminRoute'
import { ensureLocaleChunks, type LocaleChunkName } from '../i18n/i18n'

/** Lazy-loads a route module and its required locale chunk(s) in parallel before rendering. */
function lazyWithLocale<T extends React.ComponentType<object>>(
  loader: () => Promise<{ default: T }>,
  chunks: ReadonlyArray<LocaleChunkName>,
) {
  return lazy(async () => {
    const [mod] = await Promise.all([loader(), ensureLocaleChunks(chunks)])
    return mod
  })
}

// Lazy-loaded routes & app shell
const AppShell = lazy(() => import('./AppShell').then((m) => ({ default: m.AppShell })))
const HomePage = lazy(() => import('../features/home/screens/HomeScreen'))
const TransactionsPage = lazyWithLocale(
  () => import('../features/transactions/screens/TransactionListScreen'),
  ['transactions', 'accounts', 'reports'],
)
const TrashPage = lazyWithLocale(
  () => import('../features/transactions/screens/TrashScreen'),
  ['transactions', 'accounts'],
)
const TransactionEditorPage = lazyWithLocale(
  () => import('../features/transactions/screens/TransactionEditorScreen'),
  ['transactions', 'accounts'],
)
const AccountsPage = lazyWithLocale(
  () => import('../features/accounts/screens/AccountsScreen'),
  ['accounts', 'transactions'],
)
const AccountDetailPage = lazyWithLocale(
  () => import('../features/accounts/screens/AccountDetailScreen'),
  ['accounts', 'transactions'],
)
const BudgetsPage = lazyWithLocale(
  () => import('../features/budgets/screens/BudgetsScreen'),
  ['planning', 'transactions'],
)
const BillsPage = lazyWithLocale(
  () => import('../features/bills/screens/BillsScreen'),
  ['planning', 'transactions'],
)
const LoansPage = lazyWithLocale(
  () => import('../features/loans/screens/LoansScreen'),
  ['planning'],
)
const GoalsPage = lazyWithLocale(
  () => import('../features/goals/screens/GoalsScreen'),
  ['planning'],
)
const PeoplePage = lazyWithLocale(
  () => import('../features/people/screens/PeopleScreen'),
  ['accounts', 'transactions'],
)
const PersonDetailPage = lazyWithLocale(
  () => import('../features/people/screens/PersonDetailScreen'),
  ['accounts', 'transactions'],
)
const ReportSummaryPage = lazyWithLocale(
  () => import('../features/reports/screens/SummaryScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportCategoriesPage = lazyWithLocale(
  () => import('../features/reports/screens/CategoriesScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportDescriptionPage = lazyWithLocale(
  () => import('../features/reports/screens/DescriptionReportScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportTrendsPage = lazyWithLocale(
  () => import('../features/reports/screens/TrendsScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportNetWorthPage = lazyWithLocale(
  () => import('../features/reports/screens/NetWorthScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportBudgetPage = lazyWithLocale(
  () => import('../features/reports/screens/BudgetReportScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportForecastPage = lazyWithLocale(
  () => import('../features/reports/screens/ForecastScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportCashbackPage = lazyWithLocale(
  () => import('../features/reports/screens/CashbackRoiScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const ReportRecapPage = lazyWithLocale(
  () => import('../features/reports/screens/MonthlyRecapScreen'),
  ['reports', 'planning', 'accounts', 'transactions'],
)
const CalendarPage = lazyWithLocale(
  () => import('../features/reports/screens/CalendarScreen'),
  ['reports', 'transactions', 'accounts'],
)
const ShareTargetPage = lazyWithLocale(
  () => import('../features/import/screens/ShareTargetScreen'),
  ['settings', 'transactions'],
)
const ManageCategoriesPage = lazyWithLocale(
  () => import('../features/categories/screens/ManageCategoriesScreen'),
  ['transactions'],
)
const SettingsPage = lazyWithLocale(
  () => import('../features/settings/screens/SettingsScreen'),
  ['settings', 'transactions'],
)
const OnboardingPage = lazyWithLocale(
  () => import('../features/onboarding/screens/OnboardingScreen'),
  ['settings'],
)
const SignInPage = lazy(() => import('../features/auth/screens/SignInScreen'))
const SignUpPage = lazy(() => import('../features/auth/screens/SignUpScreen'))
const ResetPasswordPage = lazy(() => import('../features/auth/screens/ResetPasswordScreen'))
const UpdatePasswordPage = lazy(() => import('../features/auth/screens/UpdatePasswordScreen'))
const MagicLinkPage = lazy(() => import('../features/auth/screens/MagicLinkScreen'))
const VerifyEmailPage = lazy(() => import('../features/auth/screens/VerifyEmailScreen'))
const AuthCallbackPage = lazy(() => import('../features/auth/screens/AuthCallbackScreen'))
const HelpPage = lazy(() => import('../features/help/screens/HelpScreen'))
const AdminDashboardPage = lazy(() =>
  import('../features/admin/screens/AdminDashboardScreen').then((m) => ({
    default: m.AdminDashboardScreen,
  })),
)
const AdminTicketDetailPage = lazy(() =>
  import('../features/admin/screens/AdminTicketDetailScreen').then((m) => ({
    default: m.AdminTicketDetailScreen,
  })),
)
const AdminLoginPage = lazy(() =>
  import('../features/admin/screens/AdminLoginScreen').then((m) => ({
    default: m.AdminLoginScreen,
  })),
)

const fallback = (
  <div className="min-h-dvh p-6 max-w-3xl mx-auto space-y-4">
    <CardSkeleton className="h-36" />
    <TransactionRowSkeleton />
    <TransactionRowSkeleton />
  </div>
)

/** Guard: redirect signed-in users away from auth pages */
function RedirectIfAuthed({ children }: { children: React.ReactNode }) {
  const session = useAuthStore((s) => s.session)
  const isLoading = useAuthStore((s) => s.isLoading)
  const hydrationStatus = useAuthStore((s) => s.hydrationStatus)
  const profile = useAuthStore((s) => s.profile)

  if (isLoading || hydrationStatus === 'loading') return fallback
  if (!session) return <>{children}</>
  // Signed in — go to onboarding if not onboarded, else home
  if (session && (!profile?.onboardedAt)) return <Navigate to="/onboarding" replace />
  return <Navigate to="/" replace />
}

/** Guard: require authentication */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const session = useAuthStore((s) => s.session)
  const isLoading = useAuthStore((s) => s.isLoading)
  const hydrationStatus = useAuthStore((s) => s.hydrationStatus)
  const location = useLocation()

  if (isLoading || hydrationStatus === 'loading') {
    return (
      <div className="min-h-dvh p-6 max-w-3xl mx-auto space-y-4">
        <CardSkeleton className="h-36" />
        <TransactionRowSkeleton />
      </div>
    )
  }

  if (!session) {
    // Preserve the intended destination
    return <Navigate to="/auth/sign-in" state={{ from: location }} replace />
  }
  return <>{children}</>
}

/** Guard: require onboarding to be completed */
function RequireOnboarded({ children }: { children: React.ReactNode }) {
  const session = useAuthStore((s) => s.session)
  const profile = useAuthStore((s) => s.profile)
  const isLoading = useAuthStore((s) => s.isLoading)
  const hydrationStatus = useAuthStore((s) => s.hydrationStatus)

  if (isLoading || hydrationStatus === 'loading') {
    return (
      <div className="min-h-dvh p-6 max-w-3xl mx-auto space-y-4">
        <CardSkeleton className="h-36" />
        <TransactionRowSkeleton />
        <p className="text-center text-sm text-text-muted">Restoring your data…</p>
      </div>
    )
  }

  if (!session) return <Navigate to="/auth/sign-in" replace />

  // Check the per-user localStorage hint for fast offline relaunch
  const userId = session.user.id
  const onboardedHint = localStorage.getItem(`sanchay_onboarded_${userId}`)

  if (!profile?.onboardedAt && !onboardedHint) {
    return <Navigate to="/onboarding" replace />
  }

  return <>{children}</>
}

/** Guard: redirect already-onboarded users away from onboarding */
function RequireNotOnboarded({ children }: { children: React.ReactNode }) {
  const profile = useAuthStore((s) => s.profile)
  const session = useAuthStore((s) => s.session)
  const isLoading = useAuthStore((s) => s.isLoading)
  const hydrationStatus = useAuthStore((s) => s.hydrationStatus)

  if (isLoading || hydrationStatus === 'loading') return fallback

  const userId = session?.user?.id
  const onboardedHint = userId ? localStorage.getItem(`sanchay_onboarded_${userId}`) : null

  if (profile?.onboardedAt || onboardedHint) {
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}

/** Redirects legacy routes while preserving query params and hash. */
export function RedirectWithQuery({
  to,
  tab,
  panel,
  remapTabParam,
}: {
  to: string
  tab?: string
  panel?: 'import' | 'export'
  remapTabParam?: string
}) {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const incomingTab = params.get('tab')
  if (remapTabParam && incomingTab && incomingTab !== tab) {
    params.set(remapTabParam, incomingTab)
  }
  if (tab) params.set('tab', tab)
  if (panel) params.set('panel', panel)
  const qs = params.toString()
  return <Navigate to={`${to}${qs ? `?${qs}` : ''}${location.hash}`} replace />
}

/** Dynamic start-screen switcher at `/` (Daily Ledger default, or Home/Calendar). */
function StartScreenIndex() {
  const startScreen = useSettingsStore((s) => s.startScreen)
  if (startScreen === 'home') return <HomePage />
  if (startScreen === 'calendar') return <CalendarPage />
  return <TransactionsPage />
}

export const router = createBrowserRouter([
  // Auth routes (no shell)
  {
    path: '/auth',
    element: <AuthShell />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        path: 'sign-in',
        element: (
          <RedirectIfAuthed>
            <Suspense fallback={fallback}><SignInPage /></Suspense>
          </RedirectIfAuthed>
        ),
      },
      {
        path: 'sign-up',
        element: (
          <RedirectIfAuthed>
            <Suspense fallback={fallback}><SignUpPage /></Suspense>
          </RedirectIfAuthed>
        ),
      },
      {
        path: 'reset-password',
        element: <Suspense fallback={fallback}><ResetPasswordPage /></Suspense>,
      },
      {
        path: 'update-password',
        element: <Suspense fallback={fallback}><UpdatePasswordPage /></Suspense>,
      },
      {
        path: 'magic-link',
        element: (
          <RedirectIfAuthed>
            <Suspense fallback={fallback}><MagicLinkPage /></Suspense>
          </RedirectIfAuthed>
        ),
      },
      {
        path: 'verify-email',
        element: <Suspense fallback={fallback}><VerifyEmailPage /></Suspense>,
      },
      // P0-A: OAuth/magic-link/email-confirm callback handler
      {
        path: 'callback',
        element: <Suspense fallback={fallback}><AuthCallbackPage /></Suspense>,
      },
      {
        path: 'help',
        element: <Suspense fallback={fallback}><HelpPage /></Suspense>,
      },
    ],
  },
  // Admin dashboard (role-gated; redirects unauthenticated users to /admin/login)
  {
    path: '/admin',
    errorElement: <RouteErrorBoundary />,
    element: (
      <AdminRoute>
        <Suspense fallback={fallback}>
          <AdminDashboardPage />
        </Suspense>
      </AdminRoute>
    ),
  },
  {
    path: '/admin/tickets/:ticketId',
    errorElement: <RouteErrorBoundary />,
    element: (
      <AdminRoute>
        <Suspense fallback={fallback}>
          <AdminTicketDetailPage />
        </Suspense>
      </AdminRoute>
    ),
  },
  {
    path: '/admin/login',
    errorElement: <RouteErrorBoundary />,
    element: (
      <Suspense fallback={fallback}>
        <AdminLoginPage />
      </Suspense>
    ),
  },
  // Onboarding (P0-B: wrapped in RequireNotOnboarded to prevent re-visiting)
  {
    path: '/onboarding',
    errorElement: <RouteErrorBoundary />,
    element: (
      <RequireAuth>
        <RequireNotOnboarded>
          <Suspense fallback={fallback}>
            <OnboardingPage />
          </Suspense>
        </RequireNotOnboarded>
      </RequireAuth>
    ),
  },
  // App routes (with shell)
  {
    path: '/',
    errorElement: <RouteErrorBoundary />,
    element: (
      <RequireAuth>
        <RequireOnboarded>
          <AppShell />
        </RequireOnboarded>
      </RequireAuth>
    ),
    children: [
      { index: true, element: <StartScreenIndex />, handle: { titleKey: 'nav.daily' } },
      { path: 'home', element: <HomePage />, handle: { titleKey: 'nav.home' } },
      { path: 'transactions', element: <TransactionsPage />, handle: { titleKey: 'nav.transactions' } },
      {
        path: 'transactions/trash',
        element: <TrashPage />,
        errorElement: <RouteErrorBoundary />,
        handle: { titleKey: 'nav.trash' },
      },
      // P1-J: Editor routes get hideTabBar so AppShell hides the mobile tab bar
      {
        path: 'transactions/new',
        element: <TransactionEditorPage />,
        handle: { titleKey: 'nav.newTransaction', hideTabBar: true },
      },
      {
        path: 'transactions/:id',
        element: <TransactionEditorPage />,
        handle: { titleKey: 'nav.editTransaction', hideTabBar: true },
      },
      { path: 'accounts', element: <AccountsPage />, handle: { titleKey: 'nav.accounts' } },
      { path: 'accounts/:id', element: <AccountDetailPage />, handle: { titleKey: 'nav.accountDetail' } },
      { path: 'budgets', element: <BudgetsPage />, handle: { titleKey: 'nav.budgets' } },
      { path: 'bills', element: <BillsPage />, handle: { titleKey: 'nav.bills' } },
      { path: 'loans', element: <LoansPage />, handle: { titleKey: 'nav.loans' } },
      { path: 'goals', element: <GoalsPage />, handle: { titleKey: 'nav.goals' } },
      { path: 'people', element: <PeoplePage />, handle: { titleKey: 'nav.people' } },
      { path: 'people/:personId', element: <PersonDetailPage />, handle: { titleKey: 'people.personDetailTitle' } },
      { path: 'reports/summary', element: <ReportSummaryPage />, handle: { titleKey: 'nav.reportsSummary' } },
      { path: 'reports/categories', element: <ReportCategoriesPage />, handle: { titleKey: 'nav.reportsCategories' } },
      { path: 'reports/description', element: <ReportDescriptionPage />, handle: { titleKey: 'nav.reportsDescription' } },
      { path: 'reports/trends', element: <ReportTrendsPage />, handle: { titleKey: 'nav.reportsTrends' } },
      { path: 'reports/net-worth', element: <ReportNetWorthPage />, handle: { titleKey: 'nav.reportsNetWorth' } },
      { path: 'reports/budget', element: <ReportBudgetPage />, handle: { titleKey: 'nav.reportsBudget' } },
      { path: 'reports/forecast', element: <ReportForecastPage />, handle: { titleKey: 'nav.reportsForecast' } },
      { path: 'reports/cashback', element: <ReportCashbackPage />, handle: { titleKey: 'nav.reportsCashback' } },
      { path: 'reports/recap', element: <ReportRecapPage />, handle: { titleKey: 'nav.reportsRecap' } },
      { path: 'calendar', element: <CalendarPage />, handle: { titleKey: 'nav.calendar' } },
      {
        path: 'data',
        element: <RedirectWithQuery to="/settings" tab="data" />,
        handle: { titleKey: 'nav.dataBackup' },
      },
      {
        path: 'import',
        element: (
          <RedirectWithQuery to="/settings" tab="data" panel="import" remapTabParam="importTab" />
        ),
        handle: { titleKey: 'nav.importData' },
      },
      {
        path: 'export',
        element: (
          <RedirectWithQuery to="/settings" tab="data" panel="export" remapTabParam="exportTab" />
        ),
        handle: { titleKey: 'nav.export' },
      },
      { path: 'share-target', element: <ShareTargetPage />, handle: { titleKey: 'nav.shareTarget', hideTabBar: true } },
      { path: 'categories', element: <ManageCategoriesPage />, handle: { titleKey: 'nav.categories' } },
      { path: 'settings/*', element: <SettingsPage />, handle: { titleKey: 'nav.settings' } },
      { path: 'help', element: <HelpPage />, handle: { titleKey: 'nav.help' } },
    ],
  },
  // Catch-all: use replace to avoid polluting history
  { path: '*', element: <Navigate to="/" replace /> },
])

export function AppRouter() {
  return (
    <Suspense fallback={fallback}>
      <RouterProvider router={router} />
    </Suspense>
  )
}
