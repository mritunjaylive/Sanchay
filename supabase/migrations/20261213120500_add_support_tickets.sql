CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  type text NOT NULL DEFAULT 'help' CHECK (type IN ('help', 'ban_appeal')),
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  admin_reply text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

-- 1. Regular users can view their own tickets
CREATE POLICY "Users can view own tickets"
ON public.support_tickets
FOR SELECT
USING (auth.uid() = user_id);

-- 2. Regular users can create their own help tickets
CREATE POLICY "Users can create own help tickets"
ON public.support_tickets
FOR INSERT
WITH CHECK (auth.uid() = user_id AND type = 'help');

-- 3. Admins can view all tickets
CREATE POLICY "Admins can view all tickets"
ON public.support_tickets
FOR SELECT
USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- 4. Admins can reply to and update any ticket
CREATE POLICY "Admins can update all tickets"
ON public.support_tickets
FOR UPDATE
USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');