import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    try {
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) {
            return jsonResponse({ error: 'Missing Authorization header' }, 401);
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const appUrl = Deno.env.get('APP_URL') || 'https://sanchay.mritunjaylive.in';

        const userClient = createClient(supabaseUrl, supabaseAnonKey, {
            global: { headers: { Authorization: authHeader } },
        });

        const { data: { user }, error: userError } = await userClient.auth.getUser();
        if (userError || !user) {
            return jsonResponse({ error: 'Invalid or expired session' }, 401);
        }

        if (user.app_metadata?.role !== 'admin') {
            return jsonResponse({ error: 'Forbidden: Admin access required' }, 403);
        }

        const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { autoRefreshToken: false, persistSession: false },
        });

        // POST: Perform admin action on a target user
        if (req.method === 'POST') {
            const { action, targetUserId, email } = await req.json();

            if (!action || !targetUserId) {
                return jsonResponse({ error: 'Missing action or targetUserId' }, 400);
            }

            if ((action === 'ban' || action === 'delete') && targetUserId === user.id) {
                return jsonResponse({ error: 'You cannot ban or delete your own admin account' }, 400);
            }

            if (action === 'ban') {
                const { error } = await adminClient.auth.admin.updateUserById(targetUserId, {
                    ban_duration: '876000h', // ~100 years (permanent until unbanned)
                });
                if (error) return jsonResponse({ error: error.message }, 500);
                return jsonResponse({ success: true, message: 'User banned' });
            }

            if (action === 'unban') {
                const { error } = await adminClient.auth.admin.updateUserById(targetUserId, {
                    ban_duration: 'none',
                });
                if (error) return jsonResponse({ error: error.message }, 500);
                return jsonResponse({ success: true, message: 'User unbanned' });
            }

            if (action === 'delete') {
                const { error } = await adminClient.auth.admin.deleteUser(targetUserId);
                if (error) return jsonResponse({ error: error.message }, 500);
                return jsonResponse({ success: true, message: 'User deleted' });
            }

            if (action === 'reset_password') {
                if (!email) return jsonResponse({ error: 'Missing user email' }, 400);
                const { error } = await adminClient.auth.resetPasswordForEmail(email, {
                    redirectTo: `${appUrl}/auth/callback`,
                });
                if (error) return jsonResponse({ error: error.message }, 500);
                return jsonResponse({ success: true, message: `Password reset email sent to ${email}` });
            }

            return jsonResponse({ error: `Unknown action: ${action}` }, 400);
        }

        // GET: List users and compute dashboard stats
        const { data, error: listError } = await adminClient.auth.admin.listUsers({
            page: 1,
            perPage: 100,
        });

        if (listError) {
            return jsonResponse({ error: listError.message }, 500);
        }

        const now = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;

        const users = data.users.map((u) => {
            const isBanned = Boolean(u.banned_until && new Date(u.banned_until).getTime() > now);
            return {
                id: u.id,
                email: u.email ?? '',
                full_name: u.user_metadata?.full_name || u.user_metadata?.name || '',
                role: u.app_metadata?.role ?? 'user',
                email_confirmed_at: u.email_confirmed_at ?? null,
                created_at: u.created_at,
                last_sign_in_at: u.last_sign_in_at ?? null,
                banned_until: isBanned ? u.banned_until : null,
                is_banned: isBanned,
            };
        });

        const stats = {
            totalUsers: users.length,
            verifiedUsers: users.filter((u) => Boolean(u.email_confirmed_at)).length,
            unverifiedUsers: users.filter((u) => !u.email_confirmed_at).length,
            bannedUsers: users.filter((u) => u.is_banned).length,
            newLast7Days: users.filter((u) => now - new Date(u.created_at).getTime() <= 7 * dayMs).length,
            newLast30Days: users.filter((u) => now - new Date(u.created_at).getTime() <= 30 * dayMs).length,
        };

        return jsonResponse({ stats, users });
    } catch (err) {
        return jsonResponse(
            { error: err instanceof Error ? err.message : 'Unexpected error' },
            500,
        );
    }
});