
-- ============================================================
-- Étape 1 : Index composites pour requêtes haute fréquence
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_call_queue_status_created 
  ON public.call_queue(status, created_at);

CREATE INDEX IF NOT EXISTS idx_call_history_channel_status 
  ON public.call_history(channel_name, status);

CREATE INDEX IF NOT EXISTS idx_call_history_status_started 
  ON public.call_history(status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_status_created 
  ON public.incidents(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dispatches_incident 
  ON public.dispatches(incident_id, status);

CREATE INDEX IF NOT EXISTS idx_sos_responses_incident 
  ON public.sos_responses(incident_id);

CREATE INDEX IF NOT EXISTS idx_call_transfers_channel 
  ON public.call_transfers(channel_name);

-- ============================================================
-- Étape 2 : Fonction trigger — sync call_queue + incidents
-- quand call_history passe à completed/missed
-- ============================================================

CREATE OR REPLACE FUNCTION public.on_call_history_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Ne réagir que quand le statut passe à completed ou missed
  IF NEW.status IN ('completed', 'missed') AND OLD.status IN ('ringing', 'active') THEN

    -- 1. Marquer l'entrée call_queue correspondante
    UPDATE public.call_queue
    SET 
      status = CASE WHEN NEW.status = 'completed' THEN 'completed' ELSE 'abandoned' END,
      completed_at = CASE WHEN NEW.status = 'completed' THEN now() ELSE NULL END,
      abandoned_at = CASE WHEN NEW.status = 'missed' THEN now() ELSE NULL END
    WHERE channel_name = NEW.channel_name
      AND status IN ('waiting', 'assigned', 'answered');

    -- 2. Marquer l'incident comme ended si encore en statut new
    UPDATE public.incidents
    SET 
      status = 'ended',
      ended_by = COALESCE(NEW.ended_by, 'system'),
      updated_at = now()
    WHERE reference = NEW.channel_name
      AND status = 'new';

    -- 3. Redistribuer les appels en attente aux opérateurs disponibles
    PERFORM public.auto_assign_queue();
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================
-- Étape 3 : Attacher le trigger à call_history
-- ============================================================

DROP TRIGGER IF EXISTS trg_call_history_status_change ON public.call_history;

CREATE TRIGGER trg_call_history_status_change
  AFTER UPDATE ON public.call_history
  FOR EACH ROW
  EXECUTE FUNCTION public.on_call_history_status_change();
