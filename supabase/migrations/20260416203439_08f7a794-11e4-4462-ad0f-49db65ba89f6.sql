-- Trigger: when an incident is forced to a closed status manually,
-- automatically release all linked dispatches that are still active
-- (so units don't stay "busy" forever).

CREATE OR REPLACE FUNCTION public.on_incident_closed_release_units()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Only fire when incident transitions INTO a closed state
  IF NEW.status IN ('resolved', 'archived', 'ended', 'declasse')
     AND OLD.status NOT IN ('resolved', 'archived', 'ended', 'declasse') THEN

    UPDATE public.dispatches
    SET status = 'completed',
        completed_at = COALESCE(completed_at, now()),
        updated_at = now()
    WHERE incident_id = NEW.id
      AND status NOT IN ('completed', 'cancelled', 'mission_end');
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_on_incident_closed_release_units ON public.incidents;

CREATE TRIGGER trg_on_incident_closed_release_units
AFTER UPDATE OF status ON public.incidents
FOR EACH ROW
EXECUTE FUNCTION public.on_incident_closed_release_units();