import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { mockFrom, mockConfirmDialog, eqSpy } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockConfirmDialog: vi.fn(),
  eqSpy: vi.fn(),
}))

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: mockFrom,
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) },
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}))

vi.mock('../../../ui/confirmStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../ui/confirmStore')>()
  return {
    ...actual,
    confirmDialog: mockConfirmDialog,
  }
})

import 'fake-indexeddb/auto'
import '../../../i18n/i18n'
import { db } from '../../../db/db'
import { useAuthStore } from '../../auth/stores/authStore'
import { TransactionRow } from '../../transactions/components/TransactionRow'
import { useTransactionList } from '../../transactions/hooks/useTransactionList'
import { useSettingsStore } from '../stores/settingsStore'
import SettingsScreen from '../screens/SettingsScreen'
import { HelpSupportSection } from '../components/HelpSupportSection'
import { AdminTicketsPanel } from '../../admin/components/AdminTicketsPanel'
import ManageCategoriesScreen from '../../categories/screens/ManageCategoriesScreen'
import { CategorizationRulesModal } from '../components/CategorizationRulesModal'
import { DuplicateScannerModal } from '../../transactions/components/DuplicateScannerModal'
import type { Transaction } from '@sanchay/shared'

function buildSampleTx(overrides: Partial<Transaction> = {}): Transaction {
  const now = new Date().toISOString()
  return {
    id: 'tx-swipe-confirm-1',
    userId: 'user-local',
    type: 'expense',
    accountId: 'acc-1',
    amountMinor: 25000,
    occurredOn: '2026-12-13',
    occurredTime: null,
    categoryId: null,
    toAccountId: null,
    toAmountMinor: null,
    payee: 'Swipe Cafe',
    note: null,
    paymentMethod: null,
    fxRate: '1',
    baseAmountMinor: 25000,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    personId: null,
    iouDirection: null,
    source: 'manual',
    adjustmentSign: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 0,
    version: 1,
    ...overrides,
  }
}

function TransactionSwipeHarness({ txId }: { txId: string }) {
  const list = useTransactionList()
  const tx = list.filtered.find((item) => item.id === txId)
  if (!tx) return <div data-testid="tx-missing">missing</div>
  return (
    <TransactionRow
      transaction={tx}
      account={list.accountMap.get(tx.accountId)}
      onDelete={list.handleRowDelete}
    />
  )
}

describe('Pre-production safeguards: delete confirmations, settings tabs & ticket isolation', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await db.wipeAll()
    useSettingsStore.setState({ swipeActionsEnabled: true })
    useAuthStore.setState({ session: null, profile: null })

    // Minimal polyfills for jsdom
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  it('swipe-to-delete asks confirmation, keeps item & resets row position on Cancel, deletes on Confirm', async () => {
    const now = new Date().toISOString()
    await db.accounts.put({
      id: 'acc-1',
      userId: 'user-local',
      name: 'Main Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000,
      openingBilledMinor: 0,
      openingDate: '2026-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      currentValueMinor: null,
      valuedAt: null,
      note: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 0,
      version: 1,
    })
    const tx = buildSampleTx()
    await db.transactions.put(tx)

    render(
      <MemoryRouter>
        <TransactionSwipeHarness txId={tx.id} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Swipe Cafe')).toBeInTheDocument()
    })

    const swipeWrapper = document.querySelector('[data-swipe-row="true"]') as HTMLElement
    expect(swipeWrapper).toBeTruthy()
    const rowCard = swipeWrapper.querySelector('[role="button"]') as HTMLElement

    // Swipe left partway to reveal Delete action button
    await act(async () => {
      fireEvent.touchStart(swipeWrapper, { touches: [{ clientX: 300, clientY: 100 }] })
      fireEvent.touchMove(swipeWrapper, { touches: [{ clientX: 220, clientY: 100 }] })
      fireEvent.touchEnd(swipeWrapper, { changedTouches: [{ clientX: 220, clientY: 100 }] })
    })

    expect(rowCard.style.transform).toBe('translateX(-88px)')

    // Cancel confirmation -> row remains intact and snaps back to default position
    mockConfirmDialog.mockResolvedValueOnce(false)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    })

    expect(mockConfirmDialog).toHaveBeenCalledTimes(1)
    expect((await db.transactions.get(tx.id))?.deletedAt).toBeNull()
    await waitFor(() => {
      expect(rowCard.style.transform).toBe('')
    })

    // Confirm deletion on full swipe -> soft-deletes in Dexie
    mockConfirmDialog.mockResolvedValueOnce(true)
    await act(async () => {
      fireEvent.touchStart(swipeWrapper, { touches: [{ clientX: 300, clientY: 100 }] })
      fireEvent.touchMove(swipeWrapper, { touches: [{ clientX: 140, clientY: 100 }] })
      fireEvent.touchEnd(swipeWrapper, { changedTouches: [{ clientX: 140, clientY: 100 }] })
    })

    expect(mockConfirmDialog).toHaveBeenCalledTimes(2)
    await waitFor(async () => {
      expect((await db.transactions.get(tx.id))?.deletedAt).not.toBeNull()
    })
  })

  it('requires confirmation before deleting tags, categorization rules, or duplicate transactions', async () => {
    const now = new Date().toISOString()
    await db.tags.put({
      id: 'tag-1',
      userId: 'user-local',
      name: 'travel',
      color: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 0,
      version: 1,
    })
    await db.categorizationRules.put({
      id: 'rule-1',
      userId: 'user-local',
      name: 'Coffee rule',
      matchField: 'payee',
      matchType: 'contains',
      pattern: 'coffee',
      targetType: 'expense',
      categoryId: null,
      accountId: null,
      tagIds: [],
      priority: 10,
      enabled: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 0,
      version: 1,
    })
    await db.transactions.bulkPut([
      buildSampleTx({ id: 'dup-1', payee: 'Swiggy', occurredOn: '2026-12-13' }),
      buildSampleTx({ id: 'dup-2', payee: 'Swiggy', occurredOn: '2026-12-13' }),
    ])

    // 1. Tag delete canceled
    mockConfirmDialog.mockResolvedValueOnce(false)
    render(
      <MemoryRouter initialEntries={['/categories?tab=tags']}>
        <ManageCategoriesScreen />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('#travel')).toBeInTheDocument())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    })
    expect((await db.tags.get('tag-1'))?.deletedAt).toBeNull()

    // 2. Categorization rule delete canceled
    mockConfirmDialog.mockResolvedValueOnce(false)
    render(
      <CategorizationRulesModal isOpen={true} onClose={vi.fn()} />,
    )
    await waitFor(() => expect(screen.getByText('Coffee rule')).toBeInTheDocument())
    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' })
    await act(async () => {
      fireEvent.click(deleteButtons[deleteButtons.length - 1]!)
    })
    expect((await db.categorizationRules.get('rule-1'))?.deletedAt).toBeNull()

    // 3. Duplicate scanner delete canceled
    mockConfirmDialog.mockResolvedValueOnce(false)
    render(
      <DuplicateScannerModal isOpen={true} onClose={vi.fn()} />,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: /Keep Left/i })).toBeInTheDocument())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Keep Left/i }))
    })
    expect((await db.transactions.get('dup-2'))?.deletedAt).toBeNull()
  })

  it('renders Help & Support only inside its dedicated Settings tab (never duplicated on other tabs)', async () => {
    render(
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>,
    )

    // Default tab is Basic -> Help & Support must NOT appear
    expect(screen.queryByRole('heading', { name: /Help & Support/i })).not.toBeInTheDocument()

    // Switch through Advanced, Privacy & Security, Cloud Sync & Data Backup, About -> Help & Support stays hidden
    for (const tabLabel of ['Advanced', 'Privacy & Security', 'Cloud Sync & Data Backup', 'About']) {
      fireEvent.click(screen.getByRole('button', { name: tabLabel }))
      expect(screen.queryByRole('heading', { name: /Help & Support/i })).not.toBeInTheDocument()
    }

    // Switch to Help & Support tab -> renders Help & Support
    fireEvent.click(screen.getByRole('button', { name: /Help & Support/i }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Help & Support/i })).toBeInTheDocument()
    })
  })

  it('scopes Your Tickets strictly to currentUser.id even for admins, while /admin loads all tickets', async () => {
    const adminId = 'admin-uuid-1'
    useAuthStore.setState({
      session: {
        user: {
          id: adminId,
          email: 'admin@sanchay.app',
          app_metadata: { role: 'admin' },
          user_metadata: {},
          aud: 'authenticated',
          created_at: new Date().toISOString(),
        },
      } as never,
    })

    const ownTicket = {
      id: 't-own',
      user_id: adminId,
      email: 'admin@sanchay.app',
      type: 'help',
      subject: 'My Own Admin Inquiry',
      message: 'Question from admin',
      status: 'open',
      admin_reply: null,
      created_at: new Date().toISOString(),
    }
    const otherUserTicket = {
      id: 't-other',
      user_id: 'user-uuid-2',
      email: 'alice@example.com',
      type: 'help',
      subject: 'Alice Private Ticket',
      message: 'Only visible in /admin',
      status: 'open',
      admin_reply: null,
      created_at: new Date().toISOString(),
    }

    mockFrom.mockImplementation(() => {
      let filteredUserId: string | null = null
      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn((col: string, val: string) => {
          eqSpy(col, val)
          if (col === 'user_id') filteredUserId = val
          return builder
        }),
        order: vi.fn(async () => {
          const rows = filteredUserId
            ? [ownTicket, otherUserTicket].filter((t) => t.user_id === filteredUserId)
            : [ownTicket, otherUserTicket]
          return { data: rows, error: null }
        }),
      }
      return builder
    })

    // 1. Normal user view (even while logged in as admin) only shows admin's own ticket
    const { unmount } = render(<HelpSupportSection />)
    await waitFor(() => {
      expect(screen.getByText('My Own Admin Inquiry')).toBeInTheDocument()
    })
    expect(eqSpy).toHaveBeenCalledWith('user_id', adminId)
    expect(screen.queryByText('Alice Private Ticket')).not.toBeInTheDocument()
    unmount()

    // 2. Admin Console (/admin) displays all users' tickets without user_id scoping
    eqSpy.mockClear()
    render(
      <MemoryRouter>
        <AdminTicketsPanel />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByText('Alice Private Ticket')).toBeInTheDocument()
      expect(screen.getByText('My Own Admin Inquiry')).toBeInTheDocument()
    })
    expect(eqSpy).not.toHaveBeenCalled()
  })
})
