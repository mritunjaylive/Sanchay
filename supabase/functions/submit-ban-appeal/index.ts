import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

    if (req.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    try {
        const { email, message } = await req.json();
        const trimmedEmail = String(email ?? '').trim().toLowerCase();
        const trimmedMessage = String(message ?? '').trim();

        if (!trimmedEmail || !trimmedMessage) {
            return jsonResponse({ error: 'Email and appeal message are required' }, 400);
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

        const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { autoRefreshToken: false, persistSession: false },
        });

        // Verify the email belongs to an actually banned user
        const { data: listData, error: listError } = await adminClient.auth.admin.listUsers({
            page: 1,
            perPage: 1000,
        });

        if (listError) {
            return jsonResponse({ error: listError.message }, 500);
        }

        const now = Date.now();
        const targetUser = listData.users.find(
            (u) =>
                u.email?.toLowerCase() === trimmedEmail &&
                u.banned_until &&
                new Date(u.banned_until).getTime() > now,
        );

        if (!targetUser) {
            return jsonResponse(
                { error: 'No banned account found for this email address' },
                404,
            );
        }

        const { error: insertError } = await adminClient.from('support_tickets').insert({
            user_id: targetUser.id,
            email: trimmedEmail,
            type: 'ban_appeal',
            subject: 'Account Ban Appeal',
            message: trimmedMessage,
            status: 'open',
        });

        if (insertError) {
            return jsonResponse({ error: insertError.message }, 500);
        }

        return jsonResponse({
            success: true,
            message: 'Your ban appeal has been submitted. An admin will review it shortly.',
        });
    } catch (err) {
        return jsonResponse(
            { error: err instanceof Error ? err.message : 'Unexpected error' },
            500,
        );
    }
});