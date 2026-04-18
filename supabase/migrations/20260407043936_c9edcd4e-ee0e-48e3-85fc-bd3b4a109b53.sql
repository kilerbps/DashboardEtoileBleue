
-- Bug 1: Update trigger to also close incidents in 'in_progress' status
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

    -- 2. Close incident — now includes 'in_progress' so answered calls get cleaned up
    UPDATE public.incidents
    SET 
      status = 'ended',
      ended_by = COALESCE(NEW.ended_by, 'system'),
      updated_at = now()
    WHERE reference = NEW.channel_name
      AND status IN ('new', 'pending', 'in_progress');

    -- 3. Redistribute waiting calls only for missed
    IF NEW.status = 'missed' THEN
      PERFORM public.auto_assign_queue();
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- Bug 2: Strengthen deduplication — block if citizen has ANY active incident (in_progress), regardless of age
CREATE OR REPLACE FUNCTION public.deduplicate_incident()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.citizen_id IS NOT NULL THEN
    -- Block if citizen has an in_progress incident (call currently active), no time limit
    IF EXISTS (
      SELECT 1 FROM public.incidents
      WHERE citizen_id = NEW.citizen_id
        AND status = 'in_progress'
    ) THEN
      RAISE EXCEPTION 'Duplicate incident: citizen % has an active in_progress call', NEW.citizen_id;
    END IF;

    -- Block if citizen has a new incident within 30 seconds
    IF EXISTS (
      SELECT 1 FROM public.incidents
      WHERE citizen_id = NEW.citizen_id
        AND status = 'new'
        AND created_at > now() - interval '30 seconds'
    ) THEN
      RAISE EXCEPTION 'Duplicate incident for citizen % within 30s', NEW.citizen_id;
    END IF;

    -- Block if citizen has an ended incident within 10 seconds (prevent post-hangup re-creation)
    IF EXISTS (
      SELECT 1 FROM public.incidents
      WHERE citizen_id = NEW.citizen_id
        AND status = 'ended'
        AND updated_at > now() - interval '10 seconds'
    ) THEN
      RAISE EXCEPTION 'Duplicate incident: citizen % call just ended', NEW.citizen_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
