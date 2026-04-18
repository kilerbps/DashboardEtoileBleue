
-- ============================================================================
-- File d'attente d'appels (Call Queue)
-- ============================================================================
-- Gère la distribution intelligente des appels entrants aux opérateurs
-- selon la priorité et les spécialités.
--
-- Cycle de vie : waiting → assigned → answered → completed / abandoned
-- ============================================================================

CREATE TABLE public.call_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  
  -- Identifiants de l'appel
  call_id uuid REFERENCES public.call_history(id) ON DELETE SET NULL,
  incident_id uuid REFERENCES public.incidents(id) ON DELETE SET NULL,
  channel_name text NOT NULL,
  
  -- Infos appelant
  caller_name text,
  caller_phone text,
  
  -- Priorité et catégorisation
  priority text NOT NULL DEFAULT 'medium',  -- critical, high, medium, low
  category text DEFAULT 'general',           -- medical, fire, security, rescue, general
  
  -- Assignation
  assigned_operator_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  
  -- Statut
  status text NOT NULL DEFAULT 'waiting',    -- waiting, assigned, answered, completed, abandoned
  
  -- Position dans la file (auto-calculée par l'ordre de created_at)
  estimated_wait_seconds integer DEFAULT 0,
  
  -- Timestamps
  created_at timestamptz NOT NULL DEFAULT now(),
  assigned_at timestamptz,
  answered_at timestamptz,
  completed_at timestamptz,
  abandoned_at timestamptz,
  
  -- Métadonnées
  caller_lat double precision,
  caller_lng double precision,
  notes text
);

-- Index pour requêtes fréquentes
CREATE INDEX idx_call_queue_status ON public.call_queue(status);
CREATE INDEX idx_call_queue_priority ON public.call_queue(priority, created_at);
CREATE INDEX idx_call_queue_operator ON public.call_queue(assigned_operator_id) WHERE status = 'assigned';

-- RLS
ALTER TABLE public.call_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Queue viewable by authenticated"
  ON public.call_queue FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Operators can insert queue entries"
  ON public.call_queue FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE POLICY "Operators can update queue entries"
  ON public.call_queue FOR UPDATE TO authenticated
  USING (true);

-- Realtime pour mise à jour instantanée de la file
ALTER PUBLICATION supabase_realtime ADD TABLE public.call_queue;
