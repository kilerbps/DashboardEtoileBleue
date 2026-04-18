CREATE TABLE public.call_transcriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id text NOT NULL,
  incident_id uuid REFERENCES public.incidents(id) ON DELETE SET NULL,
  speaker text NOT NULL DEFAULT 'unknown',
  content text NOT NULL,
  language text DEFAULT 'auto',
  is_final boolean NOT NULL DEFAULT true,
  timestamp_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint,
  operator_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.call_transcriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Transcriptions viewable by authenticated"
  ON public.call_transcriptions FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Operators can create transcriptions"
  ON public.call_transcriptions FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE INDEX idx_call_transcriptions_call_id ON public.call_transcriptions(call_id);
CREATE INDEX idx_call_transcriptions_incident_id ON public.call_transcriptions(incident_id);

ALTER PUBLICATION supabase_realtime ADD TABLE public.call_transcriptions;