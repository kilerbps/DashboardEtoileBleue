
-- Phase 1: Add columns to sos_responses
ALTER TABLE public.sos_responses ADD COLUMN IF NOT EXISTS citizen_id uuid;
ALTER TABLE public.sos_responses ADD COLUMN IF NOT EXISTS gravity_score integer DEFAULT 0;
ALTER TABLE public.sos_responses ADD COLUMN IF NOT EXISTS gravity_level text DEFAULT 'low';
ALTER TABLE public.sos_responses ADD COLUMN IF NOT EXISTS answers jsonb DEFAULT '{}'::jsonb;

-- Phase 3: Partial indexes for scalability
CREATE INDEX IF NOT EXISTS idx_call_history_ringing ON public.call_history (status, created_at) WHERE status = 'ringing';
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications (user_id, created_at) WHERE is_read = false;
CREATE INDEX IF NOT EXISTS idx_incidents_active ON public.incidents (status, created_at) WHERE status NOT IN ('resolved', 'archived', 'ended');
CREATE INDEX IF NOT EXISTS idx_call_queue_waiting ON public.call_queue (status, created_at) WHERE status IN ('waiting', 'assigned');

-- Phase 5: Rate limits table
CREATE TABLE IF NOT EXISTS public.rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  count integer NOT NULL DEFAULT 1,
  window_start timestamp with time zone NOT NULL DEFAULT now(),
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + interval '1 minute'),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_key ON public.rate_limits (key, window_start);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role only" ON public.rate_limits FOR ALL TO service_role USING (true) WITH CHECK (true);
