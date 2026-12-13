-- Expand support_tickets status to support 'closed' in addition to 'open' and 'resolved',
-- add support_ticket_comments for multi-turn replies/comments, and allow ticket owners to
-- comment on non-closed tickets or reopen/close their own tickets safely.

ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_status_check;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_status_check
  CHECK (status IN ('open', 'resolved', 'closed'));

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE TABLE IF NOT EXISTS public.support_ticket_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_role text NOT NULL CHECK (author_role IN ('user', 'admin')),
  author_email text NOT NULL DEFAULT '',
  body text NOT NULL CHECK (char_length(trim(body)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_comments_ticket_created
  ON public.support_ticket_comments (ticket_id, created_at ASC);

ALTER TABLE public.support_ticket_comments ENABLE ROW LEVEL SECURITY;

-- Prevent non-admin users from altering admin-owned or immutable ticket columns
CREATE OR REPLACE FUNCTION public.guard_user_ticket_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin' THEN
    IF NEW.status = 'closed' AND OLD.status <> 'closed' THEN
      NEW.closed_at = COALESCE(NEW.closed_at, now());
    ELSIF NEW.status <> 'closed' THEN
      NEW.closed_at = NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- Non-admins may only toggle status between 'open' and 'closed' on their own ticket
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.subject IS DISTINCT FROM OLD.subject
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.admin_reply IS DISTINCT FROM OLD.admin_reply
     OR NEW.status NOT IN ('open', 'closed') THEN
    RAISE EXCEPTION 'Only ticket status (open/closed) may be updated by the requester';
  END IF;

  IF NEW.status = 'closed' AND OLD.status <> 'closed' THEN
    NEW.closed_at = COALESCE(NEW.closed_at, now());
  ELSIF NEW.status = 'open' THEN
    NEW.closed_at = NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_user_ticket_update ON public.support_tickets;
CREATE TRIGGER trg_guard_user_ticket_update
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_user_ticket_update();

-- Allow users to reopen/close their own tickets
DROP POLICY IF EXISTS "Users can update own ticket status" ON public.support_tickets;
CREATE POLICY "Users can update own ticket status"
  ON public.support_tickets
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND status IN ('open', 'closed'));

-- Comments RLS policies
DROP POLICY IF EXISTS "Users can view comments on own tickets" ON public.support_ticket_comments;
CREATE POLICY "Users can view comments on own tickets"
  ON public.support_ticket_comments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id AND t.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can comment on own non-closed tickets" ON public.support_ticket_comments;
CREATE POLICY "Users can comment on own non-closed tickets"
  ON public.support_ticket_comments
  FOR INSERT
  WITH CHECK (
    author_role = 'user'
    AND author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id AND t.user_id = auth.uid() AND t.status <> 'closed'
    )
  );

DROP POLICY IF EXISTS "Admins can view all ticket comments" ON public.support_ticket_comments;
CREATE POLICY "Admins can view all ticket comments"
  ON public.support_ticket_comments
  FOR SELECT
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "Admins can insert ticket comments" ON public.support_ticket_comments;
CREATE POLICY "Admins can insert ticket comments"
  ON public.support_ticket_comments
  FOR INSERT
  WITH CHECK (
    author_role = 'admin'
    AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );
