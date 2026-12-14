import { supabase } from '../../../lib/supabase';

export interface AdminStats {
    totalUsers: number;
    verifiedUsers: number;
    unverifiedUsers: number;
    bannedUsers: number;
    adminUsers?: number;
    newLast7Days: number;
    newLast30Days: number;
}

export type AdminUserFilter = 'all' | 'verified' | 'unverified' | 'banned' | 'admin';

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

export interface AdminDashboardPagination {
    page: number;
    pageSize?: number;
    perPage: number;
    total: number;
    total_count?: number;
    totalPages: number;
}

export interface AdminDashboardData {
    stats: AdminStats;
    users: AdminUser[];
    total_count?: number;
    pagination?: AdminDashboardPagination;
}

export async function fetchAdminDashboard(params?: {
    search?: string;
    filter?: AdminUserFilter;
    page?: number;
    pageSize?: number;
    perPage?: number;
}): Promise<AdminDashboardData> {
    const query = new URLSearchParams();
    const trimmedSearch = params?.search?.trim();
    if (trimmedSearch) query.set('search', trimmedSearch.slice(0, 100));
    if (params?.filter && params.filter !== 'all') query.set('filter', params.filter);
    if (params?.page && params.page > 1) query.set('page', String(params.page));
    const effectivePageSize = params?.pageSize ?? params?.perPage;
    if (effectivePageSize) query.set('pageSize', String(effectivePageSize));
    const fnPath = query.toString() ? `admin-users?${query.toString()}` : 'admin-users';

    const { data, error } = await supabase.functions.invoke<AdminDashboardData>(fnPath, {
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
    options?: { userId?: string },
): Promise<{ ticket: SupportTicket; comments: TicketComment[] }> {
    let ticketQuery = supabase
        .from('support_tickets')
        .select('*')
        .eq('id', ticketId);

    if (options?.userId) {
        ticketQuery = ticketQuery.eq('user_id', options.userId);
    }

    const { data: ticketData, error: ticketError } = await ticketQuery.single();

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
    options?: { userId?: string },
): Promise<void> {
    let query = supabase
        .from('support_tickets')
        .update({
            status,
            updated_at: new Date().toISOString(),
        })
        .eq('id', ticketId);

    if (options?.userId) {
        query = query.eq('user_id', options.userId);
    }

    const { error } = await query;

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
    nextStatus,
}: AddTicketCommentParams): Promise<void> {
    const trimmed = body.trim();
    if (!trimmed) return;

    const { error: rpcError } = await supabase.rpc('add_ticket_comment_atomic', {
        p_ticket_id: ticketId,
        p_body: trimmed,
        p_next_status: nextStatus ?? null,
    });

    if (rpcError) {
        throw new Error(rpcError.message || 'Failed to post comment');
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