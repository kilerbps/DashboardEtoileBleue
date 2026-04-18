
-- Trigger function to send push notification when dispatch status changes
CREATE OR REPLACE FUNCTION public.notify_citizen_dispatch_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _supabase_url text;
  _anon_key text;
BEGIN
  -- Only fire on meaningful status changes
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  -- Only push for specific statuses
  IF NEW.status NOT IN ('dispatched', 'en_route', 'on_scene', 'en_route_hospital', 'arrived_hospital', 'mission_end', 'completed') THEN
    RETURN NEW;
  END IF;

  -- Get config
  SELECT current_setting('app.settings.supabase_url', true) INTO _supabase_url;
  SELECT current_setting('app.settings.supabase_anon_key', true) INTO _anon_key;

  IF _supabase_url IS NULL OR _anon_key IS NULL THEN
    RETURN NEW;
  END IF;

  -- Async call to edge function
  PERFORM net.http_post(
    url := _supabase_url || '/functions/v1/send-dispatch-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || _anon_key
    ),
    body := jsonb_build_object(
      'record', jsonb_build_object(
        'id', NEW.id,
        'status', NEW.status,
        'incident_id', NEW.incident_id,
        'unit_id', NEW.unit_id
      )
    )
  );

  RETURN NEW;
END;
$$;

-- Create trigger on dispatches for status changes
DROP TRIGGER IF EXISTS trg_dispatch_status_push ON public.dispatches;
CREATE TRIGGER trg_dispatch_status_push
  AFTER UPDATE ON public.dispatches
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.notify_citizen_dispatch_status();
