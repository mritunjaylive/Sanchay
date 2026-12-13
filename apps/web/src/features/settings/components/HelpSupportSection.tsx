import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../auth/stores/authStore';

interface UserTicket {
    id: string;
    subject: string;
    message: string;
    status: 'open' | 'resolved';
    admin_reply: string | null;
    created_at: string;
}

export function HelpSupportSection() {
    const user = useAuthStore((s) => s.session?.user);

    const [subject, setSubject] = useState('');
    const [message, setMessage] = useState('');
    const [tickets, setTickets] = useState<UserTicket[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadMyTickets = useCallback(async () => {
        if (!user || typeof supabase?.from !== 'function') return;
        try {
            const { data, error: fetchErr } = await supabase
                .from('support_tickets')
                .select('id, subject, message, status, admin_reply, created_at')
                .order('created_at', { ascending: false });

            if (!fetchErr && data) {
                setTickets(data as UserTicket[]);
            }
        } catch {
            // Silently ignore background ticket fetch failures when offline
        }
    }, [user]);

    useEffect(() => {
        void loadMyTickets();
    }, [loadMyTickets]);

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

    return (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-5">
            <div>
                <h2 className="text-base font-semibold text-zinc-50">Help &amp; Support</h2>
                <p className="text-xs text-zinc-400">
                    Need assistance or found a bug? Send a message to the admin.
                </p>
            </div>

            {feedback && (
                <div className="rounded-xl border border-teal-800 bg-teal-950/60 p-3 text-xs text-teal-200">
                    {feedback}
                </div>
            )}
            {error && (
                <div className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-xs text-red-200">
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
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-teal-500 focus:outline-none"
                />
                <textarea
                    required
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Describe your issue..."
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-teal-500 focus:outline-none"
                />
                <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-500 disabled:opacity-50"
                >
                    {submitting ? 'Sending...' : 'Submit Ticket'}
                </button>
            </form>

            {tickets.length > 0 && (
                <div className="space-y-2 border-t border-zinc-800 pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Your Tickets ({tickets.length})
                    </h3>
                    {tickets.map((t) => (
                        <div
                            key={t.id}
                            className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 space-y-2"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium text-zinc-100">{t.subject}</span>
                                <span
                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${t.status === 'resolved'
                                            ? 'bg-emerald-500/15 text-emerald-300'
                                            : 'bg-amber-500/15 text-amber-300'
                                        }`}
                                >
                                    {t.status === 'resolved' ? 'Resolved' : 'Open'}
                                </span>
                            </div>
                            <p className="text-xs text-zinc-400 whitespace-pre-wrap">{t.message}</p>
                            {t.admin_reply && (
                                <div className="rounded-lg border border-teal-800/50 bg-teal-950/30 p-2.5 text-xs text-teal-200">
                                    <span className="font-semibold">Reply: </span>
                                    {t.admin_reply}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}