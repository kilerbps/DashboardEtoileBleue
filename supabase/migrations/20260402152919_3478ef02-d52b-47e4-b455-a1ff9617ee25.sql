-- Security definer function to check user role without recursion
CREATE OR REPLACE FUNCTION public.get_user_role(p_auth_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role::text FROM public.users_directory WHERE auth_user_id = p_auth_user_id LIMIT 1
$$;

-- Validation trigger: ensure ended_at >= started_at + server-side duration
CREATE OR REPLACE FUNCTION public.validate_call_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.ended_at IS NOT NULL AND NEW.started_at IS NOT NULL THEN
    IF NEW.ended_at < NEW.started_at THEN
      NEW.ended_at := NEW.started_at;
    END IF;
  END IF;
  IF NEW.status IN ('completed', 'missed', 'failed') AND OLD.status IN ('ringing', 'active') THEN
    IF NEW.answered_at IS NOT NULL AND NEW.ended_at IS NOT NULL THEN
      NEW.duration_seconds := GREATEST(0, EXTRACT(EPOCH FROM (NEW.ended_at::timestamptz - NEW.answered_at::timestamptz))::integer);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_call_timestamps
  BEFORE UPDATE ON public.call_history
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_call_timestamps();

-- Operator heartbeat cleanup
CREATE OR REPLACE FUNCTION public.cleanup_stale_operators()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.users_directory
  SET is_on_call = false, active_call_id = NULL, status = 'offline'
  WHERE role IN ('call_center', 'admin', 'superviseur')
    AND status = 'online'
    AND last_seen_at < now() - interval '2 minutes';
END;
$$;

-- Updated cleanup with faster internal call timeout (60s) + stale operators
CREATE OR REPLACE FUNCTION public.cleanup_stale_queue_entries()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.call_queue
  SET status = 'abandoned', abandoned_at = now()
  WHERE status IN ('waiting', 'assigned')
    AND created_at < now() - interval '5 minutes';
  UPDATE public.call_history
  SET status = 'missed', ended_at = now(), ended_by = 'timeout'
  WHERE status = 'ringing' AND answered_at IS NULL AND call_type = 'internal'
    AND created_at < now() - interval '60 seconds';
  UPDATE public.call_history
  SET status = 'missed', ended_at = now(), ended_by = 'timeout'
  WHERE status = 'ringing' AND answered_at IS NULL AND call_type != 'internal'
    AND created_at < now() - interval '5 minutes';
  PERFORM public.cleanup_stale_operators();
END;
$$;

-- Index on channel_name for frequent lookups
CREATE INDEX IF NOT EXISTS idx_call_history_channel_name ON public.call_history (channel_name);