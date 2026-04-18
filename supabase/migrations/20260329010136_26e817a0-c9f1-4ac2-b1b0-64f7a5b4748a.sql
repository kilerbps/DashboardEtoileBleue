
-- ═══════════════════════════════════════════════════════════
-- Activation Realtime sur les tables critiques pour le mobile
-- ═══════════════════════════════════════════════════════════

-- Activer Realtime sur les tables nécessaires au mobile et au dashboard
DO $$
BEGIN
  -- Vérifier si les tables sont déjà dans la publication
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'call_history'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_history;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'incidents'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.incidents;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'units'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.units;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'call_queue'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_queue;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'users_directory'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.users_directory;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'call_transfers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_transfers;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'dispatches'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.dispatches;
  END IF;
END$$;

-- ═══════════════════════════════════════════════════════════
-- Index supplémentaire pour les lookups mobile
-- ═══════════════════════════════════════════════════════════

-- Index sur auth_user_id pour les lookups rapides de profil
CREATE INDEX IF NOT EXISTS idx_users_directory_auth_user_id ON public.users_directory (auth_user_id);

-- Index sur citizen_id dans incidents pour les requêtes du citoyen
CREATE INDEX IF NOT EXISTS idx_incidents_citizen_id ON public.incidents (citizen_id);

-- Index sur citizen_id dans call_history
CREATE INDEX IF NOT EXISTS idx_call_history_citizen_id ON public.call_history (citizen_id);

-- Index sur le statut des incidents (requêtes fréquentes)
CREATE INDEX IF NOT EXISTS idx_incidents_status ON public.incidents (status);

-- Index sur le statut des unités
CREATE INDEX IF NOT EXISTS idx_units_status ON public.units (status);
