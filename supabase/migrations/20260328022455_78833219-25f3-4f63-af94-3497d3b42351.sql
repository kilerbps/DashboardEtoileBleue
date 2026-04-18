
-- SOS Questionnaire responses table
CREATE TABLE public.sos_responses (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  incident_id UUID REFERENCES public.incidents(id) ON DELETE CASCADE,
  call_id UUID REFERENCES public.call_history(id) ON DELETE SET NULL,
  question_key TEXT NOT NULL,
  question_text TEXT NOT NULL,
  answer TEXT,
  answered_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.sos_responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "SOS responses viewable by authenticated" ON public.sos_responses FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create sos responses" ON public.sos_responses FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update sos responses" ON public.sos_responses FOR UPDATE TO authenticated USING (true);

-- Add geographic columns to incidents for filtering
ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS commune TEXT;
ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS ville TEXT DEFAULT 'Kinshasa';
ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS province TEXT DEFAULT 'Kinshasa';
ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS caller_realtime_lat DOUBLE PRECISION;
ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS caller_realtime_lng DOUBLE PRECISION;
ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS caller_realtime_updated_at TIMESTAMP WITH TIME ZONE;

-- Add geographic columns to call_history
ALTER TABLE public.call_history ADD COLUMN IF NOT EXISTS commune TEXT;
ALTER TABLE public.call_history ADD COLUMN IF NOT EXISTS ville TEXT DEFAULT 'Kinshasa';
ALTER TABLE public.call_history ADD COLUMN IF NOT EXISTS province TEXT DEFAULT 'Kinshasa';
ALTER TABLE public.call_history ADD COLUMN IF NOT EXISTS caller_lat DOUBLE PRECISION;
ALTER TABLE public.call_history ADD COLUMN IF NOT EXISTS caller_lng DOUBLE PRECISION;

-- Operator presence tracking
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_on_call BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS active_call_id TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT now();

-- Enable realtime for sos_responses
ALTER PUBLICATION supabase_realtime ADD TABLE public.sos_responses;
