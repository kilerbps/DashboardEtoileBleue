
CREATE OR REPLACE FUNCTION public.on_call_history_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IN ('completed', 'missed') AND OLD.status IN ('ringing', 'active') THEN

    -- 1. Mark call_queue entry
    UPDATE public.call_queue
    SET 
      status = CASE WHEN NEW.status = 'completed' THEN 'completed' ELSE 'abandoned' END,
      completed_at = CASE WHEN NEW.status = 'completed' THEN now() ELSE NULL END,
      abandoned_at = CASE WHEN NEW.status = 'missed' THEN now() ELSE NULL END
    WHERE channel_name = NEW.channel_name
      AND status IN ('waiting', 'assigned', 'answered');

    -- 2. Close incident ONLY if it has NOT been dispatched yet.
    --    If a dispatch exists for this incident, the incident lifecycle
    --    is now managed by the dispatch/intervention flow, not the call.
    UPDATE public.incidents
    SET 
      status = 'ended',
      ended_by = COALESCE(NEW.ended_by, 'system'),
      updated_at = now()
    WHERE reference = NEW.channel_name
      AND status IN ('new', 'pending')
      AND NOT EXISTS (
        SELECT 1 FROM public.dispatches d
        WHERE d.incident_id = incidents.id
          AND d.status NOT IN ('completed', 'cancelled')
      );

    -- 3. Redistribute waiting calls only for missed
    IF NEW.status = 'missed' THEN
      PERFORM public.auto_assign_queue();
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
