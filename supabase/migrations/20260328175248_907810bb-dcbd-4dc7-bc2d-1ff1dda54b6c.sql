-- 1. Create the missing auto_assign_queue function
CREATE OR REPLACE FUNCTION public.auto_assign_queue()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  waiting_call RECORD;
  available_op RECORD;
BEGIN
  FOR waiting_call IN
    SELECT id, priority
    FROM public.call_queue
    WHERE status = 'waiting'
    ORDER BY
      CASE priority
        WHEN 'critical' THEN 0
        WHEN 'high' THEN 1
        WHEN 'medium' THEN 2
        WHEN 'low' THEN 3
        ELSE 4
      END,
      created_at ASC
  LOOP
    SELECT id INTO available_op
    FROM public.users_directory
    WHERE role IN ('call_center', 'admin', 'superviseur')
      AND status = 'online'
      AND (is_on_call = false OR is_on_call IS NULL)
      AND available = true
    ORDER BY
      last_call_at ASC NULLS FIRST,
      call_count ASC NULLS FIRST
    LIMIT 1;

    IF available_op.id IS NOT NULL THEN
      UPDATE public.call_queue
      SET status = 'assigned',
          assigned_operator_id = available_op.id,
          assigned_at = now()
      WHERE id = waiting_call.id;
    END IF;
  END LOOP;
END;
$$;

-- 2. Clean up stale/orphaned call records
UPDATE public.call_history
SET status = 'missed', ended_at = now()
WHERE status IN ('ringing', 'active')
  AND started_at < now() - interval '1 hour';

UPDATE public.operator_calls
SET status = 'ended', ended_at = now()
WHERE status IN ('ringing', 'active')
  AND started_at < now() - interval '1 hour';

-- 3. Reset all operators to not on call (clean state)
UPDATE public.users_directory
SET is_on_call = false, active_call_id = null
WHERE is_on_call = true;