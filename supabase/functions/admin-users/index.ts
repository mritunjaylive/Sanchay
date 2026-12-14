import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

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

async function deleteUserReceipts(
    adminClient: ReturnType<typeof createClient>,
    userId: string,
): Promise<void> {
    const pageSize = 100;
    for (let guard = 0; guard < 1000; guard++) {
        const { data: files, error: listError } = await adminClient.storage
            .from('receipts')
            .list(userId, { limit: pageSize });
        if (listError) {
            throw new Error(`Receipt cleanup failed: ${listError.message}`);
        }
        if (!files || files.length === 0) break;

        const filePaths = files.map((f) => `${userId}/${f.name}`);
        const { error: removeError } = await adminClient.storage
            .from('receipts')
            .remove(filePaths);
        if (removeError) {
            throw new Error(`Receipt cleanup failed: ${removeError.message}`);
        }
        if (files.length < pageSize) break;
    }
}

async function recordAuditLog(
    adminClient: ReturnType<typeof createClient>,
    entry: {
        actorId: string;
        actorEmail: string;
        action: string;
        targetUserId: string;
        targetEmail: string;
        details?: Record<string, unknown>;
    },
): Promise<void> {
    const { error } = await adminClient.from('admin_audit_logs').insert({
        actor_id: entry.actorId,
        actor_email: entry.actorEmail,
        action: entry.action,
        target_user_id: entry.targetUserId,
        target_email: entry.targetEmail,
        details: entry.details ?? {},
    });
    if (error) {
        console.error('Failed to write admin audit log:', error.message);
    }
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

        const supabaseUrl = Deno.env.get('SUPABASE_URL');
        const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
            return jsonResponse({ error: 'Server configuration error' }, 500);
        }

        const appUrl = Deno.env.get('APP_URL') || 'https://sanchay.mritunjaylive.in';

        const userClient = createClient(supabaseUrl, supabaseAnonKey, {
            global: { headers: { Authorization: authHeader } },
        });

        const {
            data: { user },
            error: userError,
        } = await userClient.auth.getUser();
        if (userError || !user) {
            return jsonResponse({ error: 'Invalid or expired session' }, 401);
        }

        if (user.app_metadata?.role !== 'admin') {
            return jsonResponse({ error: 'Forbidden: Admin access required' }, 403);
        }

        const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { autoRefreshToken: false, persistSession: false },
        });

        // POST: Perform admin action on a target user (or list users when body has no action)
        let listBody: {
            search?: unknown;
            filter?: unknown;
            page?: unknown;
            pageSize?: unknown;
            perPage?: unknown;
        } | null = null;

        if (req.method === 'POST') {
            const body = (await req.json().catch(() => ({}))) as {
                action?: string;
                targetUserId?: string;
                search?: unknown;
                filter?: unknown;
                page?: unknown;
                pageSize?: unknown;
                perPage?: unknown;
            };

            if (!body.action && !body.targetUserId) {
                listBody = body;
            } else {
                const action = body.action;
                const targetUserId = body.targetUserId;

                if (!action || !targetUserId) {
                    return jsonResponse({ error: 'Missing action or targetUserId' }, 400);
                }

                if (!['ban', 'unban', 'delete', 'reset_password'].includes(action)) {
                    return jsonResponse({ error: `Unknown action: ${action}` }, 400);
                }

                if ((action === 'ban' || action === 'delete') && targetUserId === user.id) {
                    return jsonResponse(
                        { error: 'You cannot ban or delete your own admin account' },
                        400,
                    );
                }

                // Always fetch the authoritative target user record from auth.users
                const { data: targetData, error: targetErr } =
                    await adminClient.auth.admin.getUserById(targetUserId);
                if (targetErr || !targetData?.user) {
                    return jsonResponse({ error: 'Target user not found' }, 404);
                }

                const targetUser = targetData.user;
                const targetEmail = targetUser.email ?? '';

                if (
                    (action === 'ban' || action === 'delete') &&
                    targetUser.app_metadata?.role === 'admin'
                ) {
                    return jsonResponse(
                        { error: 'Cannot ban or delete another administrator account' },
                        403,
                    );
                }

                if (action === 'ban') {
                    const { error } = await adminClient.auth.admin.updateUserById(targetUserId, {
                        ban_duration: '876000h', // ~100 years
                    });
                    if (error) return jsonResponse({ error: error.message }, 500);

                    // Invalidate all currently active sessions & refresh tokens immediately
                    const { error: revokeErr } = await adminClient.rpc('revoke_user_sessions', {
                        p_user_id: targetUserId,
                    });
                    if (revokeErr) {
                        return jsonResponse(
                            { error: `User banned, but session revocation failed: ${revokeErr.message}` },
                            500,
                        );
                    }

                    await recordAuditLog(adminClient, {
                        actorId: user.id,
                        actorEmail: user.email ?? '',
                        action: 'ban',
                        targetUserId,
                        targetEmail,
                    });

                    return jsonResponse({ success: true, message: 'User banned and sessions revoked' });
                }

                if (action === 'unban') {
                    const { error } = await adminClient.auth.admin.updateUserById(targetUserId, {
                        ban_duration: 'none',
                    });
                    if (error) return jsonResponse({ error: error.message }, 500);

                    await recordAuditLog(adminClient, {
                        actorId: user.id,
                        actorEmail: user.email ?? '',
                        action: 'unban',
                        targetUserId,
                        targetEmail,
                    });

                    return jsonResponse({ success: true, message: 'User unbanned' });
                }

                if (action === 'delete') {
                    // 1. Delete database rows atomically
                    const { error: wipeError } = await adminClient.rpc('delete_user_data', {
                        p_user_id: targetUserId,
                    });
                    if (wipeError) {
                        return jsonResponse(
                            { error: `User data wipe failed: ${wipeError.message}` },
                            500,
                        );
                    }

                    // 2. Delete receipt files from storage before deleting auth user
                    await deleteUserReceipts(adminClient, targetUserId);

                    // 3. Delete auth user
                    const { error } = await adminClient.auth.admin.deleteUser(targetUserId);
                    if (error) return jsonResponse({ error: error.message }, 500);

                    await recordAuditLog(adminClient, {
                        actorId: user.id,
                        actorEmail: user.email ?? '',
                        action: 'delete',
                        targetUserId,
                        targetEmail,
                    });

                    return jsonResponse({ success: true, message: 'User and receipt files deleted' });
                }

                if (action === 'reset_password') {
                    if (!targetEmail) {
                        return jsonResponse({ error: 'Target user does not have an email address' }, 400);
                    }
                    const { error } = await adminClient.auth.resetPasswordForEmail(targetEmail, {
                        redirectTo: `${appUrl}/auth/callback`,
                    });
                    if (error) return jsonResponse({ error: error.message }, 500);

                    await recordAuditLog(adminClient, {
                        actorId: user.id,
                        actorEmail: user.email ?? '',
                        action: 'reset_password',
                        targetUserId,
                        targetEmail,
                    });

                    return jsonResponse({
                        success: true,
                        message: `Password reset email sent to ${targetEmail}`,
                    });
                }
            }
        }

        // GET (or list POST): Use fast SQL stats RPC + server-side search/filter/pagination RPC
        const url = new URL(req.url);
        const rawSearch = listBody?.search ?? url.searchParams.get('search') ?? url.searchParams.get('q') ?? '';
        const trimmedSearch = typeof rawSearch === 'string' ? rawSearch.trim().slice(0, 100) : '';
        const search = trimmedSearch ? trimmedSearch : null;

        const rawFilter = String(listBody?.filter ?? url.searchParams.get('filter') ?? 'all');
        if (!['all', 'verified', 'unverified', 'banned', 'admin'].includes(rawFilter)) {
            return jsonResponse({ error: `Invalid filter: ${rawFilter}` }, 400);
        }
        const filter = rawFilter;

        const rawPage = listBody?.page ?? url.searchParams.get('page') ?? '1';
        const page = Math.max(1, Number.parseInt(String(rawPage), 10) || 1);

        const rawPageSize =
            listBody?.pageSize ??
            listBody?.perPage ??
            url.searchParams.get('pageSize') ??
            url.searchParams.get('perPage') ??
            '50';
        const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(rawPageSize), 10) || 50));

        const fetchUsersPage = (targetPage: number) =>
            adminClient.rpc('list_admin_users', {
                p_search: search,
                p_filter: filter,
                p_page: targetPage,
                p_page_size: pageSize,
            });

        const [statsRes, listRes] = await Promise.all([
            adminClient.rpc('get_admin_user_stats'),
            fetchUsersPage(page),
        ]);

        if (statsRes.error) {
            return jsonResponse({ error: statsRes.error.message }, 500);
        }
        if (listRes.error) {
            return jsonResponse({ error: listRes.error.message }, 500);
        }

        type RpcUserRow = {
            id: string;
            email: string;
            full_name: string;
            role: string;
            email_confirmed_at: string | null;
            created_at: string;
            last_sign_in_at: string | null;
            banned_until: string | null;
            is_banned: boolean;
            total_count: number | string;
        };

        let rawRows = (listRes.data ?? []) as RpcUserRow[];
        let totalCount = rawRows.length > 0 ? Number(rawRows[0]?.total_count ?? 0) : 0;
        let effectivePage = page;

        // If the requested page exceeds the last real page (e.g. final user deleted or filter narrowed),
        // determine the filtered totalCount and clamp/serve the last real page instead.
        if (rawRows.length === 0 && page > 1) {
            const fallbackRes = await adminClient.rpc('list_admin_users', {
                p_search: search,
                p_filter: filter,
                p_page: 1,
                p_page_size: 1,
            });
            if (fallbackRes.error) {
                return jsonResponse({ error: fallbackRes.error.message }, 500);
            }
            if (Array.isArray(fallbackRes.data) && fallbackRes.data.length > 0) {
                totalCount = Number((fallbackRes.data[0] as RpcUserRow).total_count ?? 0);
                const clampedPages = Math.max(1, Math.ceil(totalCount / pageSize));
                effectivePage = Math.min(page, clampedPages);
                if (effectivePage !== page) {
                    const retryRes = await fetchUsersPage(effectivePage);
                    if (retryRes.error) {
                        return jsonResponse({ error: retryRes.error.message }, 500);
                    }
                    rawRows = (retryRes.data ?? []) as RpcUserRow[];
                }
            } else {
                effectivePage = 1;
            }
        }

        const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
        effectivePage = Math.min(effectivePage, totalPages);

        const rawStats = (statsRes.data ?? {}) as {
            total?: number;
            verified?: number;
            unverified?: number;
            banned?: number;
            admins?: number;
            newLast7Days?: number;
            newLast30Days?: number;
        };

        const users = rawRows.map((u) => ({
            id: u.id,
            email: u.email ?? '',
            full_name: u.full_name ?? '',
            role: u.role ?? 'user',
            email_confirmed_at: u.email_confirmed_at ?? null,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at ?? null,
            banned_until: u.banned_until ?? null,
            is_banned: Boolean(u.is_banned),
        }));

        const stats = {
            totalUsers: Number(rawStats.total ?? totalCount),
            verifiedUsers: Number(rawStats.verified ?? 0),
            unverifiedUsers: Number(rawStats.unverified ?? 0),
            bannedUsers: Number(rawStats.banned ?? 0),
            adminUsers: Number(rawStats.admins ?? 0),
            newLast7Days: Number(rawStats.newLast7Days ?? 0),
            newLast30Days: Number(rawStats.newLast30Days ?? 0),
        };

        return jsonResponse({
            stats,
            users,
            total_count: totalCount,
            pagination: {
                page: effectivePage,
                pageSize,
                perPage: pageSize,
                total: totalCount,
                total_count: totalCount,
                totalPages,
            },
        });
    } catch (err) {
        return jsonResponse(
            { error: err instanceof Error ? err.message : 'Unexpected error' },
            500,
        );
    }
});
