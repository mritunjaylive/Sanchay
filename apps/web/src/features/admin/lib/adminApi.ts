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

export type SupportTicketStatus = 'open' | 'resolved' | 'closed';

export interface SupportTicket {
    id: string;
    user_id: string;
    email: string;
    type: 'help' | 'ban_appeal';
    subject: string;
    message: string;
    status: SupportTicketStatus;
    admin_reply: string | null;
    created_at: string;
    updated_at?: string;
    closed_at?: string | null;
}

export interface TicketComment {
    id: string;
    ticket_id: string;
    author_id: string | null;
    author_role: 'user' | 'admin';
    author_email: string;
    body: string;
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

export async function fetchSupportTicketById(
    ticketId: string,
): Promise<{ ticket: SupportTicket; comments: TicketComment[] }> {
    const { data: ticketData, error: ticketError } = await supabase
        .from('support_tickets')
        .select('*')
        .eq('id', ticketId)
        .single();

    if (ticketError || !ticketData) {
        throw new Error(ticketError?.message || 'Ticket not found');
    }

    let comments: TicketComment[] = [];
    const { data: commentData, error: commentError } = await supabase
        .from('support_ticket_comments')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true });

    if (!commentError && commentData) {
        comments = commentData as TicketComment[];
    }

    return {
        ticket: ticketData as SupportTicket,
        comments,
    };
}

export async function updateTicketStatus(
    ticketId: string,
    status: SupportTicketStatus,
): Promise<void> {
    const { error } = await supabase
        .from('support_tickets')
        .update({
            status,
            updated_at: new Date().toISOString(),
        })
        .eq('id', ticketId);

    if (error) {
        throw new Error(error.message || 'Failed to update ticket status');
    }
}

export interface AddTicketCommentParams {
    ticketId: string;
    body: string;
    authorRole: 'user' | 'admin';
    authorId?: string | undefined;
    authorEmail?: string | undefined;
    nextStatus?: SupportTicketStatus | undefined;
}

export async function addTicketComment({
    ticketId,
    body,
    authorRole,
    authorId,
    authorEmail,
    nextStatus,
}: AddTicketCommentParams): Promise<void> {
    const trimmed = body.trim();
    if (!trimmed) return;

    const { error: commentError } = await supabase.from('support_ticket_comments').insert({
        ticket_id: ticketId,
        author_id: authorId ?? null,
        author_role: authorRole,
        author_email: authorEmail ?? '',
        body: trimmed,
    });

    if (commentError) {
        throw new Error(commentError.message || 'Failed to post comment');
    }

    if (authorRole === 'admin' || nextStatus) {
        const patch: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };
        if (authorRole === 'admin') {
            patch.admin_reply = trimmed;
        }
        if (nextStatus) {
            patch.status = nextStatus;
        }

        const { error: updateError } = await supabase
            .from('support_tickets')
            .update(patch)
            .eq('id', ticketId);

        if (updateError) {
            throw new Error(updateError.message || 'Failed to update ticket');
        }
    }
}

export async function replyToTicket(
    ticketId: string,
    adminReply: string,
    status: SupportTicketStatus = 'resolved',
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