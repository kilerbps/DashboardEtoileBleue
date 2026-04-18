
CREATE OR REPLACE FUNCTION public.on_incident_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  block_status jsonb;
BEGIN
  IF NEW.status = 'new' THEN
    -- Check if citizen is blocked BEFORE queuing
    IF NEW.citizen_id IS NOT NULL THEN
      SELECT public.is_citizen_blocked(NEW.citizen_id) INTO block_status;
      IF (block_status->>'blocked')::boolean = true THEN
        -- Auto-reject: mark incident as ended, do NOT queue
        NEW.status := 'ended';
        NEW.ended_by := 'system_blocked';
        NEW.notes := COALESCE(NEW.notes, '') || ' [AUTO-BLOQUÉ] Citoyen suspendu jusqu''au ' || (block_status->>'expires_at');
        RETURN NEW;
      END IF;
    END IF;

    -- Normal flow: enqueue the call
    IF NOT EXISTS (
      SELECT 1 FROM public.call_queue
      WHERE channel_name = NEW.reference
        AND status IN ('waiting', 'assigned', 'answered')
    ) THEN
      INSERT INTO public.call_queue (
        incident_id, channel_name, caller_name, caller_phone,
        priority, category, caller_lat, caller_lng, status, notes
      ) VALUES (
        NEW.id, NEW.reference, NEW.caller_name, NEW.caller_phone,
        NEW.priority::text, NEW.type, NEW.location_lat, NEW.location_lng,
        'waiting', NEW.description
      );
      PERFORM public.auto_assign_queue();
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
