import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    Inbox,
    RefreshCw,
    Send,
    ShieldAlert,
    LifeBuoy,
} from 'lucide-react';
import {
    fetchSupportTickets,
    replyToTicket,
    type SupportTicket,
} from '../lib/adminApi';

type TicketFilter = 'all' | 'open' | 'resolved' | 'ban_appeal';

export function AdminTicketsPanel() {
    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [replies, setReplies] = useState<Record<string, string>>({});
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

    async function handleReply(ticket: SupportTicket) {
        const replyText = (replies[ticket.id] ?? ticket.admin_reply ?? '').trim();
        if (!replyText) return;

        setBusyId(ticket.id);
        setError(null);
        try {
            await replyToTicket(ticket.id, replyText, 'resolved');
            setReplies((prev) => ({ ...prev, [ticket.id]: '' }));
            await loadTickets();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to send reply');
        } finally {
            setBusyId(null);
        }
    }

    const openCount = useMemo(
        () => tickets.filter((t) => t.status === 'open').length,
        [tickets],
    );

    const filteredTickets = useMemo(() => {
        return tickets.filter((t) => {
            if (filter === 'open') return t.status === 'open';
            if (filter === 'resolved') return t.status === 'resolved';
            if (filter === 'ban_appeal') return t.type === 'ban_appeal';
            return true;
        });
    }, [tickets, filter]);

    if (loading) {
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
                            {openCount > 0 && (
                                <span className="rounded-full border border-warning/30 bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-warning">
                                    {openCount} open
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-text-muted">
                            Respond to user help requests and review account ban appeals
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => void loadTickets()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-overlay transition-colors"
                >
                    <RefreshCw size={13} />
                    <span>Reload</span>
                </button>
            </div>

            {/* Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {([
                    { id: 'all', label: `All (${tickets.length})` },
                    { id: 'open', label: `Open (${openCount})` },
                    { id: 'resolved', label: `Resolved (${tickets.length - openCount})` },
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
                    {filteredTickets.map((t) => (
                        <div
                            key={t.id}
                            className="space-y-3 rounded-2xl border border-border bg-surface-elevated p-4 shadow-sm sm:p-5"
                        >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="text-sm font-bold text-text sm:text-base">
                                        {t.subject}
                                    </div>
                                    <div className="text-xs text-text-muted">
                                        {t.email} • {new Date(t.created_at).toLocaleString()}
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
                                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                            t.status === 'resolved'
                                                ? 'border-success/30 bg-success/15 text-success'
                                                : 'border-warning/30 bg-warning/15 text-warning'
                                        }`}
                                    >
                                        {t.status === 'resolved' ? 'Resolved' : 'Open'}
                                    </span>
                                </div>
                            </div>

                            <p className="rounded-xl border border-border/70 bg-surface p-3 text-sm text-text whitespace-pre-wrap">
                                {t.message}
                            </p>

                            {t.admin_reply && (
                                <div className="rounded-xl border border-primary/25 bg-primary/10 p-3 text-sm text-text">
                                    <span className="font-semibold text-primary">Admin Reply: </span>
                                    {t.admin_reply}
                                </div>
                            )}

                            <div className="flex flex-col gap-2 sm:flex-row">
                                <input
                                    type="text"
                                    placeholder={
                                        t.admin_reply ? 'Update reply...' : 'Write a reply...'
                                    }
                                    value={replies[t.id] ?? ''}
                                    onChange={(e) =>
                                        setReplies((prev) => ({
                                            ...prev,
                                            [t.id]: e.target.value,
                                        }))
                                    }
                                    className="h-9 flex-1 rounded-xl border border-border bg-surface px-3 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                                />
                                <button
                                    type="button"
                                    disabled={busyId === t.id || !(replies[t.id] ?? '').trim()}
                                    onClick={() => void handleReply(t)}
                                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40 transition-opacity"
                                >
                                    <Send size={13} />
                                    <span>
                                        {busyId === t.id ? 'Saving...' : 'Reply & Resolve'}
                                    </span>
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
