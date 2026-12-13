import { useEffect, useState } from 'react';
import {
    fetchSupportTickets,
    replyToTicket,
    type SupportTicket,
} from '../lib/adminApi';

export function AdminTicketsPanel() {
    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [replies, setReplies] = useState<Record<string, string>>({});
    const [busyId, setBusyId] = useState<string | null>(null);

    async function loadTickets() {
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
    }

    useEffect(() => {
        loadTickets();
    }, []);

    async function handleReply(ticket: SupportTicket) {
        const replyText = (replies[ticket.id] ?? ticket.admin_reply ?? '').trim();
        if (!replyText) return;

        setBusyId(ticket.id);
        setError(null);
        try {
            await replyToTicket(ticket.id, replyText, 'resolved');
            await loadTickets();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to send reply');
        } finally {
            setBusyId(null);
        }
    }

    if (loading) {
        return <div className="text-sm text-zinc-400">Loading tickets &amp; appeals...</div>;
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-zinc-200 sm:text-lg">
                    Support Tickets &amp; Ban Appeals ({tickets.length})
                </h2>
                <button
                    onClick={loadTickets}
                    className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                    Reload
                </button>
            </div>

            {error && (
                <div className="rounded-xl border border-red-800 bg-red-950/60 px-4 py-3 text-sm text-red-200">
                    {error}
                </div>
            )}

            {tickets.length === 0 ? (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center text-sm text-zinc-400">
                    No support tickets or ban appeals yet.
                </div>
            ) : (
                tickets.map((t) => (
                    <div
                        key={t.id}
                        className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5 space-y-3"
                    >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                                <div className="text-base font-semibold text-zinc-50">{t.subject}</div>
                                <div className="text-xs text-zinc-400">
                                    {t.email} • {new Date(t.created_at).toLocaleString()}
                                </div>
                            </div>

                            <div className="flex gap-2">
                                <span
                                    className={`rounded-full px-3 py-1 text-xs font-semibold border ${t.type === 'ban_appeal'
                                            ? 'bg-red-500/15 text-red-300 border-red-500/30'
                                            : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                        }`}
                                >
                                    {t.type === 'ban_appeal' ? 'Ban Appeal' : 'Help'}
                                </span>
                                <span
                                    className={`rounded-full px-3 py-1 text-xs font-semibold border ${t.status === 'resolved'
                                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                        }`}
                                >
                                    {t.status === 'resolved' ? 'Resolved' : 'Open'}
                                </span>
                            </div>
                        </div>

                        <p className="rounded-xl bg-zinc-950 p-3 text-sm text-zinc-300 whitespace-pre-wrap">
                            {t.message}
                        </p>

                        {t.admin_reply && (
                            <div className="rounded-xl border border-teal-800/50 bg-teal-950/30 p-3 text-sm text-teal-200">
                                <span className="font-semibold">Admin Reply: </span>
                                {t.admin_reply}
                            </div>
                        )}

                        <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                                type="text"
                                placeholder="Write a reply..."
                                value={replies[t.id] ?? ''}
                                onChange={(e) =>
                                    setReplies((prev) => ({ ...prev, [t.id]: e.target.value }))
                                }
                                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-teal-500 focus:outline-none"
                            />
                            <button
                                disabled={busyId === t.id || !(replies[t.id] ?? '').trim()}
                                onClick={() => handleReply(t)}
                                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-40"
                            >
                                {busyId === t.id ? 'Saving...' : 'Reply & Resolve'}
                            </button>
                        </div>
                    </div>
                ))
            )}
        </div>
    );
}