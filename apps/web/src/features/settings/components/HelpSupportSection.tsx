import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Lock, MessageSquare, RotateCcw, Send } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../auth/stores/authStore';
import {
    addTicketComment,
    fetchSupportTicketById,
    updateTicketStatus,
    type SupportTicketStatus,
    type TicketComment,
} from '../../admin/lib/adminApi';

interface UserTicket {
    id: string;
    subject: string;
    message: string;
    status: SupportTicketStatus;
    admin_reply: string | null;
    created_at: string;
    updated_at?: string;
    closed_at?: string | null;
}

const STATUS_BADGE: Record<SupportTicketStatus, { label: string; cls: string }> = {
    open: {
        label: 'Open',
        cls: 'bg-warning/15 text-warning',
    },
    resolved: {
        label: 'Resolved',
        cls: 'bg-success/15 text-success',
    },
    closed: {
        label: 'Closed',
        cls: 'bg-surface-overlay text-text-muted',
    },
};

export function HelpSupportSection() {
    const user = useAuthStore((s) => s.session?.user);

    const [subject, setSubject] = useState('');
    const [message, setMessage] = useState('');
    const [tickets, setTickets] = useState<UserTicket[]>([]);
    const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
    const [selectedTicket, setSelectedTicket] = useState<UserTicket | null>(null);
    const [comments, setComments] = useState<TicketComment[]>([]);
    const [commentBody, setCommentBody] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [detailBusy, setDetailBusy] = useState(false);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadMyTickets = useCallback(async () => {
        if (!user?.id || typeof supabase?.from !== 'function') {
            setTickets([]);
            return;
        }
        try {
            const { data, error: fetchErr } = await supabase
                .from('support_tickets')
                .select('id, subject, message, status, admin_reply, created_at, updated_at, closed_at')
                .eq('user_id', user.id)
                .order('created_at', { ascending: false });

            if (!fetchErr && data) {
                setTickets(data as UserTicket[]);
            }
        } catch {
            // Silently ignore background ticket fetch failures when offline
        }
    }, [user?.id]);

    const loadSelectedTicket = useCallback(async (ticketId: string) => {
        if (!user?.id) return;
        setDetailBusy(true);
        setError(null);
        try {
            const res = await fetchSupportTicketById(ticketId, { userId: user.id });
            setSelectedTicket(res.ticket);
            setComments(res.comments);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load ticket');
        } finally {
            setDetailBusy(false);
        }
    }, [user?.id]);

    useEffect(() => {
        void loadMyTickets();
    }, [loadMyTickets]);

    useEffect(() => {
        if (selectedTicketId) {
            void loadSelectedTicket(selectedTicketId);
        }
    }, [selectedTicketId, loadSelectedTicket]);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!user) return;

        setSubmitting(true);
        setError(null);
        setFeedback(null);

        const { error: insertErr } = await supabase.from('support_tickets').insert({
            user_id: user.id,
            email: user.email ?? '',
            type: 'help',
            subject: subject.trim(),
            message: message.trim(),
            status: 'open',
        });

        if (insertErr) {
            setError(insertErr.message);
        } else {
            setFeedback('Support ticket submitted. We will reply shortly.');
            setSubject('');
            setMessage('');
            await loadMyTickets();
        }

        setSubmitting(false);
    }

    async function handleUserComment(e: React.FormEvent) {
        e.preventDefault();
        if (!selectedTicket || !user || !commentBody.trim()) return;

        setDetailBusy(true);
        setError(null);
        try {
            await addTicketComment({
                ticketId: selectedTicket.id,
                body: commentBody,
                authorRole: 'user',
                authorId: user.id,
                authorEmail: user.email ?? '',
                nextStatus: selectedTicket.status === 'resolved' ? 'open' : undefined,
            });
            setCommentBody('');
            await loadSelectedTicket(selectedTicket.id);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to post comment');
        } finally {
            setDetailBusy(false);
        }
    }

    async function handleUserStatusChange(nextStatus: 'open' | 'closed') {
        if (!selectedTicket || !user?.id) return;
        setDetailBusy(true);
        setError(null);
        try {
            await updateTicketStatus(selectedTicket.id, nextStatus, { userId: user.id });
            await Promise.all([
                loadSelectedTicket(selectedTicket.id),
                loadMyTickets(),
            ]);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update ticket status');
        } finally {
            setDetailBusy(false);
        }
    }

    if (selectedTicketId && selectedTicket) {
        const statusCfg = STATUS_BADGE[selectedTicket.status] ?? STATUS_BADGE.open;
        const legacyReplyMissing =
            Boolean(selectedTicket.admin_reply) &&
            !comments.some(
                (c) =>
                    c.author_role === 'admin' &&
                    c.body.trim() === selectedTicket.admin_reply?.trim(),
            );

        return (
            <div className="rounded-2xl border border-border bg-surface-elevated p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            setSelectedTicketId(null);
                            setSelectedTicket(null);
                            setComments([]);
                            setError(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-overlay"
                    >
                        <ArrowLeft size={13} />
                        <span>Back to Tickets</span>
                    </button>

                    <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusCfg.cls}`}>
                            {statusCfg.label}
                        </span>
                        {selectedTicket.status !== 'closed' ? (
                            <button
                                type="button"
                                disabled={detailBusy}
                                onClick={() => void handleUserStatusChange('closed')}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text hover:bg-surface-overlay disabled:opacity-40"
                            >
                                <Lock size={12} />
                                <span>Close Ticket</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={detailBusy}
                                onClick={() => void handleUserStatusChange('open')}
                                className="inline-flex items-center gap-1 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning hover:bg-warning/20 disabled:opacity-40"
                            >
                                <RotateCcw size={12} />
                                <span>Reopen Ticket</span>
                            </button>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
                        {error}
                    </div>
                )}

                <div className="space-y-1">
                    <h2 className="text-base font-bold text-text">{selectedTicket.subject}</h2>
                    <p className="text-xs text-text-muted">
                        Opened {new Date(selectedTicket.created_at).toLocaleString()}
                    </p>
                </div>

                <div className="rounded-xl border border-border bg-surface p-3.5 text-sm text-text whitespace-pre-wrap">
                    {selectedTicket.message}
                </div>

                <div className="space-y-2.5">
                    {legacyReplyMissing && selectedTicket.admin_reply && (
                        <div className="rounded-xl border border-primary/25 bg-primary/10 p-3 text-xs text-text">
                            <span className="font-semibold text-primary">Support Reply: </span>
                            {selectedTicket.admin_reply}
                        </div>
                    )}

                    {comments.map((c) => (
                        <div
                            key={c.id}
                            className={`rounded-xl border p-3 text-xs space-y-1 ${
                                c.author_role === 'admin'
                                    ? 'border-primary/25 bg-primary/10'
                                    : 'border-border bg-surface'
                            }`}
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span
                                    className={`font-semibold ${
                                        c.author_role === 'admin' ? 'text-primary' : 'text-text'
                                    }`}
                                >
                                    {c.author_role === 'admin' ? 'Support Team' : 'You'}
                                </span>
                                <span className="text-text-muted">
                                    {new Date(c.created_at).toLocaleString()}
                                </span>
                            </div>
                            <p className="text-sm text-text whitespace-pre-wrap">{c.body}</p>
                        </div>
                    ))}
                </div>

                {selectedTicket.status === 'closed' ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-xs text-text-muted">
                        <span>This ticket is closed. Reopen it to add a comment.</span>
                        <button
                            type="button"
                            disabled={detailBusy}
                            onClick={() => void handleUserStatusChange('open')}
                            className="font-semibold text-primary hover:underline"
                        >
                            Reopen
                        </button>
                    </div>
                ) : (
                    <form onSubmit={handleUserComment} className="flex flex-col gap-2 sm:flex-row">
                        <input
                            type="text"
                            required
                            value={commentBody}
                            onChange={(e) => setCommentBody(e.target.value)}
                            placeholder="Write a reply or follow-up comment..."
                            className="h-9 flex-1 rounded-xl border border-border bg-surface px-3 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                        />
                        <button
                            type="submit"
                            disabled={detailBusy || !commentBody.trim()}
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
                        >
                            <Send size={13} />
                            <span>{detailBusy ? 'Sending...' : 'Comment'}</span>
                        </button>
                    </form>
                )}
            </div>
        );
    }

    return (
        <div className="rounded-2xl border border-border bg-surface-elevated p-5 space-y-5">
            <div>
                <h2 className="text-base font-semibold text-text">Help &amp; Support</h2>
                <p className="text-xs text-text-muted">
                    Need assistance or found a bug? Send a message below or email{' '}
                    <a
                        href="mailto:sanchay@mritunjaylive.in"
                        className="font-medium text-primary hover:underline"
                    >
                        sanchay@mritunjaylive.in
                    </a>
                    .
                </p>
            </div>

            {feedback && (
                <div className="rounded-xl border border-success/30 bg-success/10 p-3 text-xs text-success">
                    {feedback}
                </div>
            )}
            {error && (
                <div className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
                    {error}
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
                <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Subject (e.g., Sync issue, Feature request)"
                    className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                />
                <textarea
                    required
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Describe your issue..."
                    className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-base sm:text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                />
                <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-white hover:opacity-95 disabled:opacity-50"
                >
                    {submitting ? 'Sending...' : 'Submit Ticket'}
                </button>
            </form>

            {tickets.length > 0 && (
                <div className="space-y-2 border-t border-border pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                        Your Tickets ({tickets.length})
                    </h3>
                    {tickets.map((t) => {
                        const statusCfg = STATUS_BADGE[t.status] ?? STATUS_BADGE.open;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setSelectedTicketId(t.id)}
                                className="w-full text-left rounded-xl border border-border bg-surface p-3 space-y-2 hover:border-primary/40 transition-colors"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-medium text-text">{t.subject}</span>
                                    <span
                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusCfg.cls}`}
                                    >
                                        {statusCfg.label}
                                    </span>
                                </div>
                                <p className="line-clamp-2 text-xs text-text-muted whitespace-pre-wrap">
                                    {t.message}
                                </p>
                                <div className="flex items-center justify-between text-[11px] text-primary font-medium">
                                    <span className="inline-flex items-center gap-1">
                                        <MessageSquare size={11} />
                                        Open ticket conversation
                                    </span>
                                    {t.admin_reply && <span>Admin replied</span>}
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
