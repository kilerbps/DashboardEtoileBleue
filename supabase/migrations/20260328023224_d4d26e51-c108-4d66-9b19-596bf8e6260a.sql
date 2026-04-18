
-- Table for inter-operator calls (signaling)
CREATE TABLE public.operator_calls (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  caller_profile_id UUID NOT NULL,
  callee_profile_id UUID NOT NULL,
  channel_name TEXT NOT NULL,
  call_type TEXT NOT NULL DEFAULT 'audio',
  status TEXT NOT NULL DEFAULT 'ringing',
  caller_name TEXT,
  started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  answered_at TIMESTAMP WITH TIME ZONE,
  ended_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.operator_calls ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Operator calls viewable by authenticated" ON public.operator_calls FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create calls" ON public.operator_calls FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update calls" ON public.operator_calls FOR UPDATE TO authenticated USING (true);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.operator_calls;
