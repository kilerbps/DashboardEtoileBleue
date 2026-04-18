CREATE OR REPLACE FUNCTION public.auto_assign_queue()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  waiting_call RECORD;
  available_op RECORD;
BEGIN
  FOR waiting_call IN
    SELECT id, priority FROM public.call_queue
    WHERE status = 'waiting'
    ORDER BY
      CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END,
      created_at ASC
  LOOP
    SELECT ud.id INTO available_op
    FROM public.users_directory ud
    WHERE ud.role IN ('call_center', 'admin', 'superviseur')
      AND ud.status = 'online'
      AND ud.available = true
      AND (
        SELECT count(*) FROM public.call_queue cq
        WHERE cq.assigned_operator_id = ud.id
          AND cq.status IN ('assigned', 'answered')
      ) < 5
    ORDER BY
      (SELECT count(*) FROM public.call_queue cq2
       WHERE cq2.assigned_operator_id = ud.id
         AND cq2.status IN ('assigned', 'answered')) ASC,
      ud.last_call_at ASC NULLS FIRST
    LIMIT 1;

    IF available_op.id IS NOT NULL THEN
      UPDATE public.call_queue
      SET status = 'assigned', assigned_operator_id = available_op.id, assigned_at = now()
      WHERE id = waiting_call.id;
    END IF;
  END LOOP;
END;
$$;