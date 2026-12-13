import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../auth/stores/authStore';
import { AdminTicketsPanel } from '../components/AdminTicketsPanel';
import {
    fetchAdminDashboard,
    performAdminAction,
    type AdminAction,
    type AdminDashboardData,
    type AdminUser,
} from '../lib/adminApi';

export function AdminDashboardScreen() {
    const navigate = useNavigate();
    const currentUser = useAuthStore((s) => s.session?.user);

    const [data, setData] = useState<AdminDashboardData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busyUserId, setBusyUserId] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<string | null>(null);

    async function loadData() {
        setLoading(true);
        setError(null);
        try {
            const result = await fetchAdminDashboard();
            setData(result);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong');
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadData();
    }, []);

    async function handleAction(action: AdminAction, target: AdminUser) {
        const confirmMessages: Record<AdminAction, string> = {
            ban: `Ban ${target.email}? They will be blocked from signing in or re-registering.`,
            unban: `Unban ${target.email}?`,
            delete: `Permanently delete ${target.email} and all their cloud data? This cannot be undone.`,
            reset_password: `Send a password reset email to ${target.email}?`,
        };

        if (!window.confirm(confirmMessages[action])) return;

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

    if (loading && !data) {
        return (
            <div className="min-h-screen bg-zinc-950 p-6 text-base text-zinc-400">
                Loading admin dashboard...
            </div>
        );
    }

    const stats = data?.stats;
    const users = data?.users ?? [];

    const statCards = stats
        ? [
            { label: 'Total Users', value: stats.totalUsers },
            { label: 'Verified', value: stats.verifiedUsers },
            { label: 'Unverified', value: stats.unverifiedUsers },
            { label: 'Banned', value: stats.bannedUsers },
            { label: 'New (7 Days)', value: stats.newLast7Days },
            { label: 'New (30 Days)', value: stats.newLast30Days },
        ]
        : [];

    return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100">
            <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
                {/* Header */}
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate(-1)}
                            className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
                        >
                            ← Back
                        </button>
                        <div>
                            <h1 className="text-xl font-bold text-zinc-50 sm:text-2xl">Admin Dashboard</h1>
                            <p className="text-xs text-zinc-400 sm:text-sm">
                                User statistics &amp; account controls
                            </p>
                        </div>
                    </div>

                    <button
                        onClick={loadData}
                        disabled={loading}
                        className="rounded-xl bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-500 disabled:opacity-50"
                    >
                        {loading ? 'Refreshing...' : 'Refresh'}
                    </button>
                </div>

                {/* Banners */}
                {feedback && (
                    <div className="rounded-xl border border-teal-800 bg-teal-950/60 px-4 py-3 text-sm text-teal-200">
                        {feedback}
                    </div>
                )}
                {error && (
                    <div className="rounded-xl border border-red-800 bg-red-950/60 px-4 py-3 text-sm text-red-200">
                        {error}
                    </div>
                )}

                {/* Stats Grid */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                    {statCards.map((card) => (
                        <div
                            key={card.label}
                            className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5"
                        >
                            <div className="text-xs font-medium text-zinc-400 sm:text-sm">{card.label}</div>
                            <div className="mt-2 text-2xl font-bold text-zinc-50 sm:text-3xl">{card.value}</div>
                        </div>
                    ))}
                </div>

                {/* Users List */}
                <div className="space-y-3">
                    <h2 className="text-base font-semibold text-zinc-200 sm:text-lg">
                        Users ({users.length})
                    </h2>

                    {users.map((u) => {
                        const isSelf = u.id === currentUser?.id;
                        const isBusy = busyUserId === u.id;

                        return (
                            <div
                                key={u.id}
                                className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5 space-y-4"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <div className="text-base font-semibold text-zinc-50">
                                            {u.full_name || 'No name'}
                                        </div>
                                        <div className="text-sm text-zinc-400">{u.email}</div>
                                        <div className="mt-1 text-xs text-zinc-500">
                                            Joined: {new Date(u.created_at).toLocaleDateString()}
                                            {u.last_sign_in_at &&
                                                ` • Last login: ${new Date(u.last_sign_in_at).toLocaleDateString()}`}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap gap-2">
                                        {u.role === 'admin' && (
                                            <span className="rounded-full bg-purple-500/15 px-3 py-1 text-xs font-semibold text-purple-300 border border-purple-500/30">
                                                Admin
                                            </span>
                                        )}
                                        {u.is_banned ? (
                                            <span className="rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-300 border border-red-500/30">
                                                Banned
                                            </span>
                                        ) : u.email_confirmed_at ? (
                                            <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 border border-emerald-500/30">
                                                Verified
                                            </span>
                                        ) : (
                                            <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300 border border-amber-500/30">
                                                Unverified
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Action Row */}
                                <div className="flex flex-wrap gap-2 border-t border-zinc-800 pt-3">
                                    <button
                                        disabled={isBusy}
                                        onClick={() => handleAction('reset_password', u)}
                                        className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
                                    >
                                        Send Reset
                                    </button>

                                    {!isSelf && (
                                        <>
                                            <button
                                                disabled={isBusy}
                                                onClick={() => handleAction(u.is_banned ? 'unban' : 'ban', u)}
                                                className="rounded-lg border border-amber-700/50 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
                                            >
                                                {u.is_banned ? 'Unban' : 'Ban'}
                                            </button>

                                            <button
                                                disabled={isBusy}
                                                onClick={() => handleAction('delete', u)}
                                                className="rounded-lg border border-red-700/50 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                                            >
                                                Delete
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>

                <AdminTicketsPanel />
            </div>
        </div>
    );
}