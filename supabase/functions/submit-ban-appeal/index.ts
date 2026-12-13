import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_MESSAGE_LEN = 2000;
const GENERIC_APPEAL_MESSAGE =
    'If a banned account matches that email address, your appeal has been recorded for review.';

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
}

function getClientIp(req: Request): string {
    const cfIp = req.headers.get('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp;
    const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (xff) return xff;
    return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    if (req.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    try {
        const body = (await req.json().catch(() => ({}))) as {
            email?: unknown;
            message?: unknown;
        };
        const trimmedEmail = String(body.email ?? '').trim().toLowerCase();
        const trimmedMessage = String(body.message ?? '').trim();

        if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) || trimmedEmail.length > 320) {
            return jsonResponse({ error: 'Please provide a valid email address' }, 400);
        }

        if (!trimmedMessage) {
            return jsonResponse({ error: 'Appeal message is required' }, 400);
        }

        if (trimmedMessage.length > MAX_MESSAGE_LEN) {
            return jsonResponse(
                { error: `Appeal message must be ${MAX_MESSAGE_LEN} characters or fewer` },
                400,
            );
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL');
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        if (!supabaseUrl || !supabaseServiceKey) {
            return jsonResponse({ error: 'Server configuration error' }, 500);
        }

        const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { autoRefreshToken: false, persistSession: false },
        });

        const { data, error } = await adminClient.rpc('submit_ban_appeal_by_email', {
            p_email: trimmedEmail,
            p_message: trimmedMessage,
            p_client_ip: getClientIp(req),
        });

        if (error) {
            return jsonResponse({ error: 'Unable to submit ban appeal right now' }, 500);
        }

        const result = data as { rate_limited?: boolean } | null;
        if (result?.rate_limited) {
            return jsonResponse(
                { error: 'Too many requests. Please wait before submitting again.' },
                429,
            );
        }

        // Always return the same generic message regardless of account existence or ban state
        return jsonResponse({
            success: true,
            message: GENERIC_APPEAL_MESSAGE,
        });
    } catch (err) {
        return jsonResponse(
            { error: err instanceof Error ? err.message : 'Unexpected error' },
            500,
        );
    }
});
