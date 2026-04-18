CREATE OR REPLACE FUNCTION public.on_incident_resolved()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IN ('resolved', 'archived', 'ended', 'declasse') AND OLD.status NOT IN ('resolved', 'archived', 'ended', 'declasse') THEN
    IF NEW.resolved_at IS NULL AND NEW.status IN ('resolved', 'archived') THEN
      NEW.resolved_at := now();
    END IF;
    UPDATE public.call_queue
    SET status = 'completed', completed_at = now()
    WHERE incident_id = NEW.id
      AND status IN ('waiting', 'assigned', 'answered');
  END IF;
  RETURN NEW;
END;
$function$;