-- Index for fast API key lookups by hash
CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON public.api_keys (key_hash);

-- Composite index for rate limiting lookups
CREATE INDEX IF NOT EXISTS idx_rate_limits_key_window ON public.rate_limits (key, window_start);

-- Cleanup function for expired rate limit entries
CREATE OR REPLACE FUNCTION public.cleanup_expired_rate_limits()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM public.rate_limits WHERE expires_at < now();
END;
$$;

-- Update cleanup_stale_queue_entries to also clean rate_limits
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
  WHERE status = 'ringing' AND answered_at IS NULL AND call_type = 'internal'
    AND created_at < now() - interval '60 seconds';
  UPDATE public.call_history
  SET status = 'missed', ended_at = now(), ended_by = 'timeout'
  WHERE status = 'ringing' AND answered_at IS NULL AND call_type != 'internal'
    AND created_at < now() - interval '5 minutes';
  PERFORM public.cleanup_stale_operators();
  PERFORM public.cleanup_expired_rate_limits();
END;
$$;