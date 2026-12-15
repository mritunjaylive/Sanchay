import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    CheckCircle2,
    LifeBuoy,
    Lock,
    MessageSquarePlus,
    RefreshCw,
    RotateCcw,
    Send,
    ShieldAlert,
    ShieldCheck,
    UserCheck,
    X,
} from 'lucide-react';
import { useAuthStore } from '../../auth/stores/authStore';
import { confirmDialog } from '../../../ui';
import {
    addTicketComment,
    fetchSupportTicketById,
    performAdminAction,
    updateTicketStatus,
    type SupportTicket,
    type SupportTicketStatus,
    type TicketComment,
} from '../lib/adminApi';

const STATUS_STYLES: Record<SupportTicketStatus, { label: string; cls: string }> = {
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

export function AdminTicketDetailScreen() {
    const { ticketId } = useParams<{ ticketId: string }>();
    const navigate = useNavigate();
    const currentUser = useAuthStore((s) => s.session?.user);

    const [ticket, setTicket] = useState<SupportTicket | null>(null);
    const [comments, setComments] = useState<TicketComment[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [replyBody, setReplyBody] = useState('');
    const [feedback, setFeedback] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadTicket = useCallback(async () => {
        if (!ticketId) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetchSupportTicketById(ticketId);
            setTicket(res.ticket);
            setComments(res.comments);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load ticket');
        } finally {
            setLoading(false);
        }
    }, [ticketId]);

    useEffect(() => {
        void loadTicket();
    }, [loadTicket]);

    async function handleStatusChange(nextStatus: SupportTicketStatus, notice: string) {
        if (!ticket) return;
        setBusy(true);
        setError(null);
        setFeedback(null);
        try {
            await updateTicketStatus(ticket.id, nextStatus);
            setFeedback(notice);
            await loadTicket();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update ticket');
        } finally {
            setBusy(false);
        }
    }

    async function handlePostComment(nextStatus?: SupportTicketStatus) {
        if (!ticket || !replyBody.trim()) return;
        setBusy(true);
        setError(null);
        setFeedback(null);
        try {
            await addTicketComment({
                ticketId: ticket.id,
                body: replyBody,
                authorRole: 'admin',
                authorId: currentUser?.id,
                authorEmail: currentUser?.email ?? 'Admin',
                nextStatus,
            });
            setReplyBody('');
            setFeedback(
                nextStatus === 'closed'
                    ? 'Reply posted and ticket closed.'
                    : nextStatus === 'resolved'
                        ? 'Reply posted and ticket resolved.'
                        : 'Comment posted.',
            );
            await loadTicket();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to post reply');
        } finally {
            setBusy(false);
        }
    }

    async function handleUnbanAndClose() {
        if (!ticket) return;
        const confirmed = await confirmDialog({
            title: 'Unban & Close Appeal',
            message: `Unban ${ticket.email} and close this appeal ticket?`,
            confirmLabel: 'Unban & Close',
            variant: 'default',
        });
        if (!confirmed) {
            return;
        }
        setBusy(true);
        setError(null);
        setFeedback(null);
        try {
            await performAdminAction('unban', ticket.user_id, ticket.email);
            await addTicketComment({
                ticketId: ticket.id,
                body: 'Account unbanned after appeal review. Closing ticket.',
                authorRole: 'admin',
                authorId: currentUser?.id,
                authorEmail: currentUser?.email ?? 'Admin',
                nextStatus: 'closed',
            });
            setFeedback(`Unbanned ${ticket.email} and closed appeal.`);
            await loadTicket();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to unban user');
        } finally {
            setBusy(false);
        }
    }

    if (loading && !ticket) {
        return (
            <div className="min-h-screen bg-surface p-4 sm:p-6 text-text">
                <div className="mx-auto max-w-4xl space-y-4">
                    <div className="h-12 w-56 animate-pulse rounded-xl bg-surface-elevated" />
                    <div className="h-44 animate-pulse rounded-2xl border border-border bg-surface-elevated" />
                    <div className="h-32 animate-pulse rounded-2xl border border-border bg-surface-elevated" />
                </div>
            </div>
        );
    }

    const legacyReplyMissingFromThread =
        Boolean(ticket?.admin_reply) &&
        !comments.some(
            (c) => c.author_role === 'admin' && c.body.trim() === ticket?.admin_reply?.trim(),
        );

    return (
        <div className="min-h-screen bg-surface text-text pb-[env(safe-area-inset-bottom)]">
            <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur-md pt-[env(safe-area-inset-top)]">
                <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate('/admin?tab=tickets')}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold text-text hover:bg-surface-overlay transition-colors"
                        >
                            <ArrowLeft size={15} />
                            <span>Back to Tickets</span>
                        </button>
                        <div className="min-w-0">
                            <h1 className="truncate text-sm font-bold text-text sm:text-base">
                                {ticket?.subject || 'Ticket Details'}
                            </h1>
                            {ticket && (
                                <p className="truncate text-xs text-text-muted">
                                    #{ticket.id.slice(0, 8)} • {ticket.email}
                                </p>
                            )}
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => void loadTicket()}
                        disabled={loading || busy}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold text-text hover:bg-surface-overlay disabled:opacity-50"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                        <span className="hidden sm:inline">Refresh</span>
                    </button>
                </div>
            </header>

            <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
                {feedback && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">
                        <div className="flex items-center gap-2">
                            <CheckCircle2 size={16} className="shrink-0" />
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
                        <div className="flex items-center gap-2">
                            <AlertCircle size={16} className="shrink-0" />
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

                {!ticket ? (
                    <div className="rounded-2xl border border-border bg-surface-elevated p-8 text-center text-sm text-text-muted">
                        Ticket could not be found.
                    </div>
                ) : (
                    <>
                        {/* Summary & Status Actions Card */}
                        <section className="rounded-2xl border border-border bg-surface-elevated p-5 space-y-4 shadow-sm">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span
                                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                                ticket.type === 'ban_appeal'
                                                    ? 'border-danger/30 bg-danger/15 text-danger'
                                                    : 'border-primary/30 bg-primary/15 text-primary'
                                            }`}
                                        >
                                            {ticket.type === 'ban_appeal' ? (
                                                <ShieldAlert size={11} />
                                            ) : (
                                                <LifeBuoy size={11} />
                                            )}
                                            {ticket.type === 'ban_appeal' ? 'Ban Appeal' : 'Help Request'}
                                        </span>
                                        <span
                                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[ticket.status].cls}`}
                                        >
                                            {STATUS_STYLES[ticket.status].label}
                                        </span>
                                    </div>
                                    <h2 className="text-lg font-bold text-text">{ticket.subject}</h2>
                                    <p className="text-xs text-text-muted">
                                        From <span className="font-medium text-text">{ticket.email}</span> • Opened{' '}
                                        {new Date(ticket.created_at).toLocaleString()}
                                        {ticket.closed_at &&
                                            ` • Closed ${new Date(ticket.closed_at).toLocaleString()}`}
                                    </p>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                    {ticket.status === 'open' && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                                void handleStatusChange('resolved', 'Ticket marked as resolved.')
                                            }
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-success/30 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success hover:bg-success/20 disabled:opacity-40"
                                        >
                                            <CheckCircle2 size={13} />
                                            <span>Mark Resolved</span>
                                        </button>
                                    )}

                                    {(ticket.status === 'resolved' || ticket.status === 'closed') && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                                void handleStatusChange('open', 'Ticket reopened.')
                                            }
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-warning/30 bg-warning/10 px-3 py-1.5 text-xs font-semibold text-warning hover:bg-warning/20 disabled:opacity-40"
                                        >
                                            <RotateCcw size={13} />
                                            <span>Reopen Ticket</span>
                                        </button>
                                    )}

                                    {ticket.status !== 'closed' && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                                void handleStatusChange('closed', 'Ticket closed.')
                                            }
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-overlay disabled:opacity-40"
                                        >
                                            <Lock size={13} />
                                            <span>Close Ticket</span>
                                        </button>
                                    )}

                                    {ticket.type === 'ban_appeal' && ticket.status !== 'closed' && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void handleUnbanAndClose()}
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-40"
                                        >
                                            <UserCheck size={13} />
                                            <span>Unban &amp; Close</span>
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Original Request Body */}
                            <div className="rounded-xl border border-border/80 bg-surface p-4 space-y-1.5">
                                <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                                    Initial Message
                                </div>
                                <p className="text-sm text-text whitespace-pre-wrap leading-relaxed">
                                    {ticket.message}
                                </p>
                            </div>
                        </section>

                        {/* Comments & Replies Thread */}
                        <section className="space-y-3">
                            <h3 className="text-sm font-bold text-text">
                                Conversation ({comments.length + (legacyReplyMissingFromThread ? 1 : 0)})
                            </h3>

                            {legacyReplyMissingFromThread && ticket.admin_reply && (
                                <div className="rounded-2xl border border-primary/25 bg-primary/10 p-4 space-y-1.5">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="inline-flex items-center gap-1 font-semibold text-primary">
                                            <ShieldCheck size={13} />
                                            Admin Reply
                                        </span>
                                        {ticket.updated_at && (
                                            <span className="text-text-muted">
                                                {new Date(ticket.updated_at).toLocaleString()}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-sm text-text whitespace-pre-wrap">{ticket.admin_reply}</p>
                                </div>
                            )}

                            {comments.length === 0 && !legacyReplyMissingFromThread ? (
                                <div className="rounded-2xl border border-border bg-surface-elevated p-5 text-center text-xs text-text-muted">
                                    No replies or comments yet.
                                </div>
                            ) : (
                                comments.map((comment) => {
                                    const isAdminComment = comment.author_role === 'admin';
                                    return (
                                        <div
                                            key={comment.id}
                                            className={`rounded-2xl border p-4 space-y-1.5 ${
                                                isAdminComment
                                                    ? 'border-primary/25 bg-primary/10'
                                                    : 'border-border bg-surface-elevated'
                                            }`}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                                            isAdminComment
                                                                ? 'bg-primary text-white'
                                                                : 'bg-surface-overlay text-text'
                                                        }`}
                                                    >
                                                        {isAdminComment ? 'Admin' : 'User'}
                                                    </span>
                                                    <span className="font-medium text-text">
                                                        {comment.author_email || (isAdminComment ? 'Admin' : ticket.email)}
                                                    </span>
                                                </div>
                                                <span className="text-text-muted">
                                                    {new Date(comment.created_at).toLocaleString()}
                                                </span>
                                            </div>
                                            <p className="text-sm text-text whitespace-pre-wrap">{comment.body}</p>
                                        </div>
                                    );
                                })
                            )}
                        </section>

                        {/* Reply & Comment Composer */}
                        <section className="rounded-2xl border border-border bg-surface-elevated p-5 space-y-3 shadow-sm">
                            {ticket.status === 'closed' ? (
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2 text-sm text-text-muted">
                                        <Lock size={16} />
                                        <span>
                                            This ticket is closed. Reopen it to post a new reply or comment.
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleStatusChange('open', 'Ticket reopened.')}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
                                    >
                                        <RotateCcw size={13} />
                                        <span>Reopen Ticket</span>
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <label
                                        htmlFor="admin-ticket-reply"
                                        className="flex items-center gap-1.5 text-xs font-semibold text-text"
                                    >
                                        <MessageSquarePlus size={14} className="text-primary" />
                                        <span>Add Reply or Comment</span>
                                    </label>
                                    <textarea
                                        id="admin-ticket-reply"
                                        rows={4}
                                        value={replyBody}
                                        onChange={(e) => setReplyBody(e.target.value)}
                                        placeholder="Write a reply or internal follow-up comment..."
                                        className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-base sm:text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                                    />
                                    <div className="flex flex-wrap items-center justify-end gap-2">
                                        <button
                                            type="button"
                                            disabled={busy || !replyBody.trim()}
                                            onClick={() => void handlePostComment()}
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-text hover:bg-surface-overlay disabled:opacity-40"
                                        >
                                            <Send size={13} />
                                            <span>Post Comment</span>
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy || !replyBody.trim()}
                                            onClick={() => void handlePostComment('resolved')}
                                            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
                                        >
                                            <CheckCircle2 size={13} />
                                            <span>Reply &amp; Resolve</span>
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy || !replyBody.trim()}
                                            onClick={() => void handlePostComment('closed')}
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-overlay px-3.5 py-2 text-xs font-semibold text-text hover:opacity-90 disabled:opacity-40"
                                        >
                                            <Lock size={13} />
                                            <span>Reply &amp; Close</span>
                                        </button>
                                    </div>
                                </>
                            )}
                        </section>
                    </>
                )}
            </main>
        </div>
    );
}
