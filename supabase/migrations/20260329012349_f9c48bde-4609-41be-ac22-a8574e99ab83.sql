-- Table messages pour la messagerie persistante
CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL,
  recipient_id text NOT NULL,
  recipient_type text NOT NULL DEFAULT 'unit',
  content text NOT NULL,
  type text NOT NULL DEFAULT 'text',
  audio_url text,
  audio_duration integer,
  intervention_id text,
  read_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Messages viewable by authenticated" ON public.messages FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated can create messages" ON public.messages FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated can update messages" ON public.messages FOR UPDATE TO authenticated USING (true);

ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;

-- Table active_rescuers pour le suivi GPS temps réel
CREATE TABLE public.active_rescuers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  accuracy double precision,
  heading double precision,
  speed double precision,
  battery integer,
  status text DEFAULT 'active',
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.active_rescuers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Rescuers viewable by authenticated" ON public.active_rescuers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated can insert rescuers" ON public.active_rescuers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated can update rescuers" ON public.active_rescuers FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated can delete rescuers" ON public.active_rescuers FOR DELETE TO authenticated USING (true);

ALTER PUBLICATION supabase_realtime ADD TABLE public.active_rescuers;

-- Index pour performances
CREATE INDEX idx_messages_recipient ON public.messages (recipient_id, created_at DESC);
CREATE INDEX idx_messages_intervention ON public.messages (intervention_id) WHERE intervention_id IS NOT NULL;
CREATE INDEX idx_active_rescuers_user ON public.active_rescuers (user_id);
CREATE INDEX idx_active_rescuers_updated ON public.active_rescuers (updated_at DESC);