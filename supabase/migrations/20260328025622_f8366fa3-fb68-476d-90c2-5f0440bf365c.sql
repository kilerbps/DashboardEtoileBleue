
-- Add specialties array to profiles for operator badges
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS specialties text[] DEFAULT '{}'::text[];

-- Create call_transfers table for tracking transfers
CREATE TABLE public.call_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_operator_id uuid NOT NULL,
  to_operator_id uuid NOT NULL,
  call_id text,
  incident_id uuid,
  call_type text NOT NULL DEFAULT 'audio',
  channel_name text,
  status text NOT NULL DEFAULT 'pending',
  transfer_notes text,
  context_data jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  rejected_at timestamptz
);

ALTER TABLE public.call_transfers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Transfers viewable by authenticated" ON public.call_transfers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create transfers" ON public.call_transfers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update transfers" ON public.call_transfers FOR UPDATE TO authenticated USING (true);

-- Enable realtime for call_transfers
ALTER PUBLICATION supabase_realtime ADD TABLE public.call_transfers;
