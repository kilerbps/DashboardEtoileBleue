
-- ============================================================================
-- Auto-insertion dans call_queue quand un nouvel incident SOS est créé
-- ============================================================================

CREATE OR REPLACE FUNCTION public.on_incident_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Insérer automatiquement dans la file d'attente pour les nouveaux incidents
  IF NEW.status = 'new' THEN
    INSERT INTO public.call_queue (
      incident_id,
      channel_name,
      caller_name,
      caller_phone,
      priority,
      category,
      caller_lat,
      caller_lng,
      status,
      notes
    ) VALUES (
      NEW.id,
      NEW.reference,
      NEW.caller_name,
      NEW.caller_phone,
      NEW.priority::text,
      NEW.type,
      NEW.location_lat,
      NEW.location_lng,
      'waiting',
      NEW.description
    );
    
    -- Tenter l'auto-assignation immédiate
    PERFORM public.auto_assign_queue();
  END IF;
  
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_incident_to_queue ON public.incidents;
CREATE TRIGGER trg_incident_to_queue
  AFTER INSERT ON public.incidents
  FOR EACH ROW
  EXECUTE FUNCTION public.on_incident_created();

-- Quand un incident est résolu/archivé, marquer la queue entry correspondante
CREATE OR REPLACE FUNCTION public.on_incident_resolved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('resolved', 'archived') AND OLD.status NOT IN ('resolved', 'archived') THEN
    UPDATE public.call_queue
    SET status = 'completed', completed_at = now()
    WHERE incident_id = NEW.id
      AND status IN ('waiting', 'assigned', 'answered');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_incident_resolved ON public.incidents;
CREATE TRIGGER trg_incident_resolved
  AFTER UPDATE ON public.incidents
  FOR EACH ROW
  EXECUTE FUNCTION public.on_incident_resolved();
