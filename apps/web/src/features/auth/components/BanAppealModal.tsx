import { useState } from 'react';
import { submitBanAppeal } from '../../admin/lib/adminApi';

interface BanAppealModalProps {
    initialEmail?: string;
    onClose: () => void;
}

export function BanAppealModal({ initialEmail = '', onClose }: BanAppealModalProps) {
    const [email, setEmail] = useState(initialEmail);
    const [message, setMessage] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setSubmitting(true);
        setError(null);

        try {
            const res = await submitBanAppeal(email, message);
            setSuccess(res.message);
            setMessage('');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to submit appeal');
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-zinc-100 space-y-4">
                <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold text-zinc-50">Appeal Account Ban</h2>
                    <button onClick={onClose} className="text-sm text-zinc-400 hover:text-zinc-200">
                        ✕
                    </button>
                </div>

                {success ? (
                    <div className="space-y-4">
                        <div className="rounded-xl border border-teal-800 bg-teal-950/60 p-4 text-sm text-teal-200">
                            {success}
                        </div>
                        <button
                            onClick={onClose}
                            className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-medium text-white hover:bg-teal-500"
                        >
                            Close
                        </button>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <p className="text-sm text-zinc-400">
                            If you believe your account was banned by mistake, explain below and an admin will review it.
                        </p>

                        {error && (
                            <div className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-sm text-red-200">
                                {error}
                            </div>
                        )}

                        <div className="space-y-1">
                            <label htmlFor="ban-appeal-email" className="text-xs font-medium text-zinc-300">Account Email</label>
                            <input
                                id="ban-appeal-email"
                                type="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@example.com"
                                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-teal-500 focus:outline-none"
                            />
                        </div>

                        <div className="space-y-1">
                            <label htmlFor="ban-appeal-reason" className="text-xs font-medium text-zinc-300">Reason for Appeal</label>
                            <textarea
                                id="ban-appeal-reason"
                                required
                                rows={4}
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                placeholder="Explain why your account should be unbanned..."
                                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-base sm:text-sm text-zinc-100 focus:border-teal-500 focus:outline-none"
                            />
                        </div>

                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="flex-1 rounded-xl border border-zinc-700 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submitting}
                                className="flex-1 rounded-xl bg-teal-600 py-2.5 text-sm font-medium text-white hover:bg-teal-500 disabled:opacity-50"
                            >
                                {submitting ? 'Submitting...' : 'Submit Appeal'}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}