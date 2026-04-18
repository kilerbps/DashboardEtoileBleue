CREATE OR REPLACE FUNCTION public.cleanup_stale_queue_entries()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.call_queue
  SET status = 'abandoned', abandoned_at = now()
  WHERE status IN ('waiting', 'assigned')
    AND created_at < now() - interval '5 minutes';
    
  UPDATE public.call_history
  SET status = 'missed', ended_at = now(), ended_by = 'timeout'
  WHERE status = 'ringing'
    AND answered_at IS NULL
    AND created_at < now() - interval '5 minutes';
END;
$$;