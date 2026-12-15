import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    Ban,
    CalendarDays,
    CheckCircle2,
    Clock,
    KeyRound,
    RefreshCw,
    Search,
    ShieldAlert,
    ShieldCheck,
    Trash2,
    TrendingUp,
    UserCheck,
    Users,
    X,
} from 'lucide-react';
import { useAuthStore } from '../../auth/stores/authStore';
import { confirmDialog } from '../../../ui';
import { AdminTicketsPanel } from '../components/AdminTicketsPanel';
import {
    fetchAdminDashboard,
    performAdminAction,
    type AdminAction,
    type AdminDashboardData,
    type AdminUser,
    type AdminUserFilter,
} from '../lib/adminApi';

type DashboardSection = 'users' | 'tickets';
const ADMIN_PAGE_SIZE = 50;

function getInitials(name: string | null | undefined, email: string): string {
    const source = (name || email || 'U').trim();
    const parts = source.split(/\s+/);
    if (parts.length >= 2) {
        return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
}

export function AdminDashboardScreen() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const currentUser = useAuthStore((s) => s.session?.user);

    const [data, setData] = useState<AdminDashboardData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busyUserId, setBusyUserId] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [userQuery, setUserQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const debouncedQueryRef = useRef('');
    const [userFilter, setUserFilter] = useState<AdminUserFilter>('all');
    const [page, setPage] = useState(1);
    // Guards against a slow, older response overwriting a newer one (search-as-you-type).
    const requestSeq = useRef(0);
    const activeSection: DashboardSection =
        searchParams.get('tab') === 'tickets' ? 'tickets' : 'users';

    function setActiveSection(tab: DashboardSection) {
        if (tab === 'tickets') {
            setSearchParams({ tab: 'tickets' }, { replace: true });
        } else {
            setSearchParams({}, { replace: true });
        }
    }

    useEffect(() => {
        const timer = window.setTimeout(() => {
            const next = userQuery.trim();
            if (next === debouncedQueryRef.current) return;
            debouncedQueryRef.current = next;
            setDebouncedQuery(next);
            setPage(1);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [userQuery]);

    const loadData = useCallback(async () => {
        const seq = ++requestSeq.current;
        setLoading(true);
        setError(null);
        try {
            const result = await fetchAdminDashboard({
                ...(debouncedQuery ? { search: debouncedQuery } : {}),
                filter: userFilter,
                page,
                pageSize: ADMIN_PAGE_SIZE,
            });
            if (seq !== requestSeq.current) return;
            setData(result);
            const servedPage = result.pagination?.page;
            if (servedPage && servedPage !== page) {
                setPage(servedPage);
            }
        } catch (err) {
            if (seq !== requestSeq.current) return;
            setError(err instanceof Error ? err.message : 'Something went wrong');
        } finally {
            if (seq === requestSeq.current) setLoading(false);
        }
    }, [debouncedQuery, userFilter, page]);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    async function handleAction(action: AdminAction, target: AdminUser) {
        const confirmMessages: Record<AdminAction, string> = {
            ban: `Ban ${target.email}? They will be blocked from signing in or re-registering.`,
            unban: `Unban ${target.email}?`,
            delete: `Permanently delete ${target.email} and all their cloud data? This cannot be undone.`,
            reset_password: `Send a password reset email to ${target.email}?`,
        };
        const confirmTitles: Record<AdminAction, string> = {
            ban: 'Ban User',
            unban: 'Unban User',
            delete: 'Delete User',
            reset_password: 'Reset Password',
        };

        const confirmed = await confirmDialog({
            title: confirmTitles[action],
            message: confirmMessages[action],
            confirmLabel: confirmTitles[action],
            variant: action === 'ban' || action === 'delete' ? 'danger' : 'default',
        });
        if (!confirmed) return;

        setBusyUserId(target.id);
        setFeedback(null);
        setError(null);

        try {
            const res = await performAdminAction(action, target.id, target.email);
            setFeedback(res.message);
            await loadData();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Action failed');
        } finally {
            setBusyUserId(null);
        }
    }

    const stats = data?.stats;
    const users = useMemo(() => data?.users ?? [], [data?.users]);
    const totalCount = data?.total_count ?? data?.pagination?.total_count ?? data?.pagination?.total ?? users.length;
    const totalPages = Math.max(1, data?.pagination?.totalPages ?? Math.ceil(totalCount / ADMIN_PAGE_SIZE));

    if (loading && !data) {
        return (
            <div className="min-h-screen bg-surface text-text">
                <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
                    <div className="h-14 w-64 animate-pulse rounded-2xl bg-surface-elevated" />
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                        {Array.from({ length: 6 }).map((_, idx) => (
                            <div
                                key={idx}
                                className="h-24 animate-pulse rounded-2xl border border-border bg-surface-elevated"
                            />
                        ))}
                    </div>
                    <div className="space-y-3">
                        {Array.from({ length: 3 }).map((_, idx) => (
                            <div
                                key={idx}
                                className="h-28 animate-pulse rounded-2xl border border-border bg-surface-elevated"
                            />
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    const statCards = stats
        ? [
            {
                label: 'Total Users',
                value: stats.totalUsers,
                icon: Users,
                tone: 'text-primary bg-primary/10 border-primary/20',
            },
            {
                label: 'Verified',
                value: stats.verifiedUsers,
                icon: UserCheck,
                tone: 'text-success bg-success/10 border-success/20',
            },
            {
                label: 'Unverified',
                value: stats.unverifiedUsers,
                icon: Clock,
                tone: 'text-warning bg-warning/10 border-warning/20',
            },
            {
                label: 'Banned',
                value: stats.bannedUsers,
                icon: ShieldAlert,
                tone: 'text-danger bg-danger/10 border-danger/20',
            },
            {
                label: 'New (7 Days)',
                value: stats.newLast7Days,
                icon: TrendingUp,
                tone: 'text-primary bg-primary/10 border-primary/20',
            },
            {
                label: 'New (30 Days)',
                value: stats.newLast30Days,
                icon: CalendarDays,
                tone: 'text-text bg-surface-overlay border-border',
            },
        ]
        : [];

    const filterOptions: { id: AdminUserFilter; label: string }[] = [
        { id: 'all', label: `All (${stats?.totalUsers ?? totalCount})` },
        { id: 'verified', label: `Verified (${stats?.verifiedUsers ?? 0})` },
        { id: 'unverified', label: `Unverified (${stats?.unverifiedUsers ?? 0})` },
        { id: 'banned', label: `Banned (${stats?.bannedUsers ?? 0})` },
        {
            id: 'admin',
            label: stats?.adminUsers !== undefined ? `Admins (${stats.adminUsers})` : 'Admins',
        },
    ];

    return (
        <div className="min-h-screen bg-surface text-text pb-[env(safe-area-inset-bottom)]">
            {/* Sticky Top Bar */}
            <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur-md pt-[env(safe-area-inset-top)]">
                <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            aria-label="Back to Sanchay"
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text hover:bg-surface-overlay transition-colors"
                        >
                            <ArrowLeft size={16} />
                        </button>
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                            <ShieldCheck size={18} />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <h1 className="truncate text-base font-bold tracking-tight text-text sm:text-lg">
                                    Admin Console
                                </h1>
                                <span className="hidden sm:inline-flex rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                                    Sanchay
                                </span>
                            </div>
                            <p className="truncate text-xs text-text-muted">
                                {currentUser?.email
                                    ? `Signed in as ${currentUser.email}`
                                    : 'User statistics, access controls & support'}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => void loadData()}
                        disabled={loading}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 transition-opacity sm:text-sm"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                        <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
                    </button>
                </div>
            </header>

            <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
                {/* Banners */}
                {feedback && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">
                        <div className="flex items-center gap-2.5">
                            <CheckCircle2 size={17} className="shrink-0" />
                            <span>{feedback}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setFeedback(null)}
                            aria-label="Dismiss message"
                            className="rounded-lg p-1 hover:bg-success/15"
                        >
                            <X size={14} />
                        </button>
                    </div>
                )}
                {error && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
                        <div className="flex items-center gap-2.5">
                            <AlertCircle size={17} className="shrink-0" />
                            <span>{error}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setError(null)}
                            aria-label="Dismiss error"
                            className="rounded-lg p-1 hover:bg-danger/15"
                        >
                            <X size={14} />
                        </button>
                    </div>
                )}

                {/* KPI Bento Grid */}
                <section aria-label="Platform metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {statCards.map((card) => {
                        const Icon = card.icon;
                        return (
                            <div
                                key={card.label}
                                className="rounded-2xl border border-border bg-surface-elevated p-4 shadow-sm transition-colors hover:border-primary/30"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-text-muted">{card.label}</span>
                                    <span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${card.tone}`}>
                                        <Icon size={14} />
                                    </span>
                                </div>
                                <div className="mt-2.5 text-2xl font-extrabold tabular-nums tracking-tight text-text">
                                    {card.value}
                                </div>
                            </div>
                        );
                    })}
                </section>

                {/* Section Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                    <div className="inline-flex rounded-xl border border-border bg-surface-elevated p-1">
                        {([
                            { id: 'users', label: `Users (${stats?.totalUsers ?? totalCount})` },
                            { id: 'tickets', label: 'Support & Appeals' },
                        ] as const).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveSection(tab.id)}
                                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${activeSection === tab.id
                                    ? 'bg-primary text-white shadow-sm'
                                    : 'text-text-muted hover:text-text'
                                    }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Users Directory Section */}
                {activeSection === 'users' && (
                    <section className="space-y-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h2 className="text-base font-bold text-text sm:text-lg">
                                    User Accounts ({totalCount}
                                    {stats && totalCount !== stats.totalUsers ? ` of ${stats.totalUsers}` : ''})
                                </h2>
                                <p className="text-xs text-text-muted">
                                    Search accounts, inspect verification status, or run moderation actions
                                </p>
                            </div>

                            <div className="relative w-full sm:w-72">
                                <Search
                                    size={15}
                                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
                                />
                                <input
                                    type="search"
                                    value={userQuery}
                                    onChange={(e) => setUserQuery(e.target.value)}
                                    placeholder="Search name or email..."
                                    aria-label="Search users"
                                    className="h-9 w-full rounded-xl border border-border bg-surface-elevated pl-9 pr-8 text-xs text-text placeholder:text-text-muted focus:border-primary focus:outline-none sm:text-sm"
                                />
                                {userQuery && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setUserQuery('');
                                            debouncedQueryRef.current = '';
                                            setDebouncedQuery('');
                                            setPage(1);
                                        }}
                                        aria-label="Clear user search"
                                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-text-muted hover:text-text"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Filter Chips */}
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                            {filterOptions.map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => {
                                        setUserFilter(opt.id);
                                        setPage(1);
                                    }}
                                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${userFilter === opt.id
                                        ? 'border-primary bg-primary/15 text-primary'
                                        : 'border-border bg-surface-elevated text-text-muted hover:text-text'
                                        }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>

                        {users.length === 0 ? (
                            <div className="rounded-2xl border border-border bg-surface-elevated p-8 text-center text-sm text-text-muted">
                                No matching user accounts found.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                                {users.map((u) => {
                                    const isSelf = u.id === currentUser?.id;
                                    const isBusy = busyUserId === u.id;

                                    return (
                                        <div
                                            key={u.id}
                                            className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface-elevated p-4 shadow-sm transition-colors hover:border-border sm:p-5"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="flex min-w-0 items-start gap-3">
                                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-xs font-bold text-text">
                                                        {getInitials(u.full_name, u.email)}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="truncate text-sm font-bold text-text sm:text-base">
                                                                {u.full_name || 'No name'}
                                                            </span>
                                                            {isSelf && (
                                                                <span className="rounded-md bg-surface-overlay px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">
                                                                    You
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="truncate text-xs text-text-muted sm:text-sm">
                                                            {u.email}
                                                        </div>
                                                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                                                            <span>
                                                                Joined {new Date(u.created_at).toLocaleDateString()}
                                                            </span>
                                                            {u.last_sign_in_at && (
                                                                <span>
                                                                    • Last login {new Date(u.last_sign_in_at).toLocaleDateString()}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                                                    {u.role === 'admin' && (
                                                        <span className="rounded-full border border-primary/30 bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                                                            Admin
                                                        </span>
                                                    )}
                                                    {u.is_banned ? (
                                                        <span className="rounded-full border border-danger/30 bg-danger/15 px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                                                            Banned
                                                        </span>
                                                    ) : u.email_confirmed_at ? (
                                                        <span className="rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-success">
                                                            Verified
                                                        </span>
                                                    ) : (
                                                        <span className="rounded-full border border-warning/30 bg-warning/15 px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                                                            Unverified
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Action Row */}
                                            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => void handleAction('reset_password', u)}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text hover:bg-surface-overlay disabled:opacity-40 transition-colors"
                                                >
                                                    <KeyRound size={12} />
                                                    <span>Send Reset</span>
                                                </button>

                                                {!isSelf && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() =>
                                                                void handleAction(u.is_banned ? 'unban' : 'ban', u)
                                                            }
                                                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 transition-colors ${u.is_banned
                                                                ? 'border-success/30 bg-success/10 text-success hover:bg-success/20'
                                                                : 'border-warning/30 bg-warning/10 text-warning hover:bg-warning/20'
                                                                }`}
                                                        >
                                                            <Ban size={12} />
                                                            <span>{u.is_banned ? 'Unban' : 'Ban'}</span>
                                                        </button>

                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() => void handleAction('delete', u)}
                                                            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-danger/20 disabled:opacity-40 transition-colors"
                                                        >
                                                            <Trash2 size={12} />
                                                            <span>Delete</span>
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {totalPages > 1 && (
                            <div className="flex items-center justify-between pt-2 text-xs text-text-muted">
                                <span>
                                    Page {page} of {totalPages} ({totalCount} matching users)
                                </span>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        disabled={loading || page <= 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        className="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 font-semibold text-text hover:bg-surface-overlay disabled:opacity-40"
                                    >
                                        Previous
                                    </button>
                                    <button
                                        type="button"
                                        disabled={loading || page >= totalPages}
                                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                        className="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 font-semibold text-text hover:bg-surface-overlay disabled:opacity-40"
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        )}
                    </section>
                )}

                {/* Support & Ban Appeals */}
                {activeSection === 'tickets' && <AdminTicketsPanel />}
            </main>
        </div>
    );
}
