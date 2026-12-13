import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    AlertCircle,
    ArrowRight,
    Inbox,
    LifeBuoy,
    Lock,
    RefreshCw,
    RotateCcw,
    ShieldAlert,
} from 'lucide-react';
import {
    fetchSupportTickets,
    updateTicketStatus,
    type SupportTicket,
    type SupportTicketStatus,
} from '../lib/adminApi';

type TicketFilter = 'all' | 'open' | 'resolved' | 'closed' | 'ban_appeal';

const STATUS_BADGE: Record<SupportTicketStatus, { label: string; cls: string }> = {
    open: {
        label: 'Open',
        cls: 'border-warning/30 bg-warning/15 text-warning',
    },
    resolved: {
        label: 'Resolved',
        cls: 'border-success/30 bg-success/15 text-success',
    },
    closed: {
        label: 'Closed',
        cls: 'border-border bg-surface-overlay text-text-muted',
    },
};

export function AdminTicketsPanel() {
    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [filter, setFilter] = useState<TicketFilter>('all');

    const loadTickets = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await fetchSupportTickets();
            setTickets(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load tickets');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadTickets();
    }, [loadTickets]);

    async function handleQuickStatus(ticketId: string, nextStatus: SupportTicketStatus) {
        setBusyId(ticketId);
        setError(null);
        try {
            await updateTicketStatus(ticketId, nextStatus);
            await loadTickets();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update ticket');
        } finally {
            setBusyId(null);
        }
    }

    const counts = useMemo(() => {
        let open = 0;
        let resolved = 0;
        let closed = 0;
        for (const t of tickets) {
            if (t.status === 'open') open += 1;
            else if (t.status === 'resolved') resolved += 1;
            else if (t.status === 'closed') closed += 1;
        }
        return { open, resolved, closed };
    }, [tickets]);

    const filteredTickets = useMemo(() => {
        return tickets.filter((t) => {
            if (filter === 'open') return t.status === 'open';
            if (filter === 'resolved') return t.status === 'resolved';
            if (filter === 'closed') return t.status === 'closed';
            if (filter === 'ban_appeal') return t.type === 'ban_appeal';
            return true;
        });
    }, [tickets, filter]);

    if (loading && tickets.length === 0) {
        return (
            <section className="space-y-3">
                <div className="h-7 w-64 animate-pulse rounded-xl bg-surface-elevated" />
                <div className="h-32 animate-pulse rounded-2xl border border-border bg-surface-elevated" />
            </section>
        );
    }

    return (
        <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-surface-elevated text-primary">
                        <Inbox size={16} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-base font-bold text-text sm:text-lg">
                                Support Tickets &amp; Ban Appeals ({tickets.length})
                            </h2>
                            {counts.open > 0 && (
                                <span className="rounded-full border border-warning/30 bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-warning">
                                    {counts.open} open
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-text-muted">
                            Select any ticket to open its dedicated thread, reply, comment, reopen, or close
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => void loadTickets()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-overlay disabled:opacity-50 transition-colors"
                >
                    <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                    <span>Reload</span>
                </button>
            </div>

            {/* Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {([
                    { id: 'all', label: `All (${tickets.length})` },
                    { id: 'open', label: `Open (${counts.open})` },
                    { id: 'resolved', label: `Resolved (${counts.resolved})` },
                    { id: 'closed', label: `Closed (${counts.closed})` },
                    { id: 'ban_appeal', label: 'Ban Appeals' },
                ] as const).map((chip) => (
                    <button
                        key={chip.id}
                        type="button"
                        onClick={() => setFilter(chip.id)}
                        className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                            filter === chip.id
                                ? 'border-primary bg-primary/15 text-primary'
                                : 'border-border bg-surface-elevated text-text-muted hover:text-text'
                        }`}
                    >
                        {chip.label}
                    </button>
                ))}
            </div>

            {error && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
                    <AlertCircle size={16} className="shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {filteredTickets.length === 0 ? (
                <div className="rounded-2xl border border-border bg-surface-elevated p-8 text-center text-sm text-text-muted">
                    No support tickets or ban appeals in this view.
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredTickets.map((t) => {
                        const statusCfg = STATUS_BADGE[t.status] ?? STATUS_BADGE.open;
                        const isBusy = busyId === t.id;

                        return (
                            <div
                                key={t.id}
                                className="space-y-3 rounded-2xl border border-border bg-surface-elevated p-4 shadow-sm transition-colors hover:border-primary/30 sm:p-5"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <Link
                                            to={`/admin/tickets/${t.id}`}
                                            className="text-sm font-bold text-text hover:text-primary transition-colors sm:text-base"
                                        >
                                            {t.subject}
                                        </Link>
                                        <div className="mt-0.5 text-xs text-text-muted">
                                            #{t.id.slice(0, 8)} • {t.email} •{' '}
                                            {new Date(t.created_at).toLocaleString()}
                                        </div>
                                    </div>

                                    <div className="flex shrink-0 gap-1.5">
                                        <span
                                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                                t.type === 'ban_appeal'
                                                    ? 'border-danger/30 bg-danger/15 text-danger'
                                                    : 'border-primary/30 bg-primary/15 text-primary'
                                            }`}
                                        >
                                            {t.type === 'ban_appeal' ? (
                                                <ShieldAlert size={11} />
                                            ) : (
                                                <LifeBuoy size={11} />
                                            )}
                                            {t.type === 'ban_appeal' ? 'Ban Appeal' : 'Help'}
                                        </span>
                                        <span
                                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusCfg.cls}`}
                                        >
                                            {statusCfg.label}
                                        </span>
                                    </div>
                                </div>

                                <p className="line-clamp-3 rounded-xl border border-border/70 bg-surface p-3 text-sm text-text whitespace-pre-wrap">
                                    {t.message}
                                </p>

                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                                    <div className="flex flex-wrap gap-2">
                                        {t.status !== 'closed' ? (
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => void handleQuickStatus(t.id, 'closed')}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text hover:bg-surface-overlay disabled:opacity-40"
                                            >
                                                <Lock size={12} />
                                                <span>Close Ticket</span>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => void handleQuickStatus(t.id, 'open')}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-xs font-medium text-warning hover:bg-warning/20 disabled:opacity-40"
                                            >
                                                <RotateCcw size={12} />
                                                <span>Reopen</span>
                                            </button>
                                        )}
                                    </div>

                                    <Link
                                        to={`/admin/tickets/${t.id}`}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 transition-opacity"
                                    >
                                        <span>Open Thread</span>
                                        <ArrowRight size={13} />
                                    </Link>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
