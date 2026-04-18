
-- Create a trigger function that calls the send-call-push edge function via pg_net
CREATE OR REPLACE FUNCTION public.notify_call_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  edge_url text;
  anon_key text;
  payload jsonb;
BEGIN
  -- Only notify for outgoing calls to citizens (not internal calls)
  IF NEW.call_type = 'internal' THEN
    RETURN NEW;
  END IF;

  -- Build the payload
  payload := jsonb_build_object(
    'type', 'INSERT',
    'table', 'call_history',
    'record', jsonb_build_object(
      'id', NEW.id,
      'channel_name', NEW.channel_name,
      'caller_name', NEW.caller_name,
      'caller_phone', NEW.caller_phone,
      'citizen_id', NEW.citizen_id,
      'call_type', NEW.call_type,
      'status', NEW.status,
      'has_video', NEW.has_video
    )
  );

  -- Get Supabase URL and anon key from environment
  edge_url := rtrim(current_setting('app.settings.supabase_url', true), '/') || '/functions/v1/send-call-push';
  anon_key := current_setting('app.settings.supabase_anon_key', true);

  -- Use pg_net to make async HTTP call (non-blocking)
  PERFORM net.http_post(
    url := edge_url,
    body := payload,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || anon_key
    )
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never block the INSERT even if notification fails
  RAISE WARNING 'send-call-push notification failed: %', SQLERRM;
  RETURN NEW;
END;
$$;

-- Create the trigger on call_history for INSERT only
DROP TRIGGER IF EXISTS trg_call_push_notification ON public.call_history;
CREATE TRIGGER trg_call_push_notification
  AFTER INSERT ON public.call_history
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_call_push();
