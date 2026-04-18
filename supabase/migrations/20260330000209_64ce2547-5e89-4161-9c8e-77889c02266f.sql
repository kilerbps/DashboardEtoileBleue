CREATE OR REPLACE FUNCTION public.on_incident_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.status = 'new' THEN
    -- Éviter les doublons : ne pas insérer si un entry existe déjà pour ce channel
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
$$;