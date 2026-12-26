import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../auth/stores/authStore';

export function AdminLoginScreen() {
    const navigate = useNavigate();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function handleAdminLogin(e: React.FormEvent) {
        e.preventDefault();
        setLoading(true);
        setError(null);

        try {
            const { data, error: signInError } = await supabase.auth.signInWithPassword({
                email: email.trim(),
                password,
            });

            if (signInError || !data.user || !data.session) {
                setError(signInError?.message || 'Invalid credentials');
                return;
            }

            if (data.user.app_metadata?.['role'] !== 'admin') {
                await supabase.auth.signOut({ scope: 'local' });
                setError('Access denied: This account does not have admin privileges.');
                return;
            }

            const switchResult = await useAuthStore
                .getState()
                .ensureLocalUser(data.user.id, { promptBeforeSwitch: true });
            if (switchResult === 'blocked_unsynced' || switchResult === 'cancelled') {
                await supabase.auth.signOut({ scope: 'local' }).catch(() => { });
                setError(
                    switchResult === 'blocked_unsynced'
                        ? 'Cannot switch accounts while you have unsynced local changes. Please sync first.'
                        : 'Account switch cancelled.',
                );
                return;
            }
            useAuthStore.setState({
                session: data.session,
                isLoading: false,
                hydrationStatus: 'ready',
                error: null,
                authTerminationReason: null,
            });
            await useAuthStore.getState().hydrateProfile(data.user.id).catch(() => { });
            void useAuthStore.getState().initialize();

            navigate('/admin', { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to sign in');
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-4 text-zinc-100">
            <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 sm:p-8 space-y-6">
                <div className="space-y-1 text-center">
                    <span className="inline-block rounded-full border border-purple-500/30 bg-purple-500/15 px-3 py-1 text-xs font-semibold text-purple-300">
                        Sanchay Admin Portal
                    </span>
                    <h1 className="pt-2 text-2xl font-bold text-zinc-50">Admin Sign In</h1>
                    <p className="text-sm text-zinc-400">
                        Sign in with an administrator account to manage users and tickets.
                    </p>
                </div>

                {error && (
                    <div className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-sm text-red-200">
                        {error}
                    </div>
                )}

                <form onSubmit={handleAdminLogin} className="space-y-4">
                    <div className="space-y-1">
                        <label htmlFor="admin-login-email" className="text-xs font-medium text-zinc-300">Admin Email</label>
                        <input
                            id="admin-login-email"
                            type="email"
                            required
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="admin@example.com"
                            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-teal-500 focus:outline-none"
                        />
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="admin-login-password" className="text-xs font-medium text-zinc-300">Password</label>
                        <input
                            id="admin-login-password"
                            type="password"
                            required
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-teal-500 focus:outline-none"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full rounded-xl bg-teal-600 py-3 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                    >
                        {loading ? 'Verifying...' : 'Sign In to Admin Dashboard'}
                    </button>
                </form>

                <div className="text-center">
                    <button
                        type="button"
                        onClick={() => navigate('/')}
                        className="text-xs text-zinc-400 hover:text-zinc-200"
                    >
                        ← Back to Sanchay App
                    </button>
                </div>
            </div>
        </div>
    );
}