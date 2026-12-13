import { supabase } from '../../../lib/supabase';

export interface AdminStats {
    totalUsers: number;
    verifiedUsers: number;
    unverifiedUsers: number;
    bannedUsers: number;
    newLast7Days: number;
    newLast30Days: number;
}

export interface AdminUser {
    id: string;
    email: string;
    full_name: string;
    role: string;
    email_confirmed_at: string | null;
    created_at: string;
    last_sign_in_at: string | null;
    banned_until: string | null;
    is_banned: boolean;
}

export interface AdminDashboardData {
    stats: AdminStats;
    users: AdminUser[];
}

export async function fetchAdminDashboard(): Promise<AdminDashboardData> {
    const { data, error } = await supabase.functions.invoke<AdminDashboardData>('admin-users', {
        method: 'GET',
    });

    if (error) {
        throw new Error(error.message || 'Failed to load admin dashboard');
    }

    if (!data) {
        throw new Error('No data returned from admin-users');
    }

    return data;
}

export type AdminAction = 'ban' | 'unban' | 'delete' | 'reset_password';

export async function performAdminAction(
    action: AdminAction,
    targetUserId: string,
    email?: string,
): Promise<{ success: boolean; message: string }> {
    const { data, error } = await supabase.functions.invoke<{
        success: boolean;
        message: string;
        error?: string;
    }>('admin-users', {
        method: 'POST',
        body: { action, targetUserId, email },
    });

    if (error) {
        throw new Error(error.message || `Failed to perform ${action}`);
    }

    if (!data?.success) {
        throw new Error(data?.error || `Action ${action} failed`);
    }

    return data;
}

export interface SupportTicket {
    id: string;
    user_id: string;
    email: string;
    type: 'help' | 'ban_appeal';
    subject: string;
    message: string;
    status: 'open' | 'resolved';
    admin_reply: string | null;
    created_at: string;
}

export async function fetchSupportTickets(): Promise<SupportTicket[]> {
    const { data, error } = await supabase
        .from('support_tickets')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) {
        throw new Error(error.message || 'Failed to load support tickets');
    }

    return (data ?? []) as SupportTicket[];
}

export async function replyToTicket(
    ticketId: string,
    adminReply: string,
    status: 'open' | 'resolved' = 'resolved',
): Promise<void> {
    const { error } = await supabase
        .from('support_tickets')
        .update({
            admin_reply: adminReply.trim(),
            status,
            updated_at: new Date().toISOString(),
        })
        .eq('id', ticketId);

    if (error) {
        throw new Error(error.message || 'Failed to update ticket');
    }
}

export async function submitBanAppeal(
    email: string,
    message: string,
): Promise<{ success: boolean; message: string }> {
    const { data, error } = await supabase.functions.invoke<{
        success: boolean;
        message: string;
        error?: string;
    }>('submit-ban-appeal', {
        method: 'POST',
        body: { email, message },
    });

    if (error) {
        throw new Error(error.message || 'Failed to submit appeal');
    }

    if (!data?.success) {
        throw new Error(data?.error || 'Could not submit ban appeal');
    }

    return data;
}