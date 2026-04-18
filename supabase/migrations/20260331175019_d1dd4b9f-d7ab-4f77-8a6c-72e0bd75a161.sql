
CREATE TABLE public.blocked_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  citizen_id uuid NOT NULL,
  blocked_by uuid NOT NULL,
  reason text NOT NULL DEFAULT '',
  duration_hours integer NOT NULL DEFAULT 168,
  blocked_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  call_id uuid,
  incident_id uuid,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_blocked_users_citizen_active ON public.blocked_users(citizen_id, is_active, expires_at);

ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Blocked users viewable by authenticated" ON public.blocked_users FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can block users" ON public.blocked_users FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update blocks" ON public.blocked_users FOR UPDATE TO authenticated USING (true);

CREATE OR REPLACE FUNCTION public.is_citizen_blocked(p_citizen_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object(
      'blocked', true,
      'expires_at', expires_at,
      'reason', reason,
      'blocked_at', blocked_at
    )
    FROM blocked_users
    WHERE citizen_id = p_citizen_id
      AND is_active = true
      AND expires_at > now()
    ORDER BY expires_at DESC
    LIMIT 1),
    '{"blocked": false}'::jsonb
  )
$$;

ALTER PUBLICATION supabase_realtime ADD TABLE public.blocked_users;
