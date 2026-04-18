
CREATE OR REPLACE FUNCTION public.claim_incoming_call(p_channel_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_operator_id uuid;
  v_queue_row record;
  v_incident_id uuid;
  v_result jsonb;
BEGIN
  -- Resolve the operator from the authenticated user
  SELECT id INTO v_operator_id
  FROM public.users_directory
  WHERE auth_user_id = auth.uid()
    AND role IN ('call_center', 'admin', 'superviseur')
  LIMIT 1;

  IF v_operator_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'operator_not_found');
  END IF;

  -- Attempt atomic claim: only if still waiting or assigned
  UPDATE public.call_queue
  SET status = 'answered',
      answered_at = now(),
      assigned_operator_id = v_operator_id
  WHERE channel_name = p_channel_name
    AND status IN ('waiting', 'assigned')
  RETURNING id, incident_id INTO v_queue_row;

  IF v_queue_row.id IS NULL THEN
    -- Check if already claimed by this operator (idempotent)
    SELECT id, incident_id INTO v_queue_row
    FROM public.call_queue
    WHERE channel_name = p_channel_name
      AND status = 'answered'
      AND assigned_operator_id = v_operator_id;

    IF v_queue_row.id IS NOT NULL THEN
      RETURN jsonb_build_object('success', true, 'already_claimed', true, 'queue_id', v_queue_row.id, 'operator_id', v_operator_id);
    END IF;

    RETURN jsonb_build_object('success', false, 'error', 'already_taken');
  END IF;

  -- Immediately claim the incident too
  v_incident_id := v_queue_row.incident_id;
  IF v_incident_id IS NOT NULL THEN
    UPDATE public.incidents
    SET status = 'in_progress',
        assigned_operator_id = v_operator_id,
        updated_at = now()
    WHERE id = v_incident_id
      AND status IN ('new', 'pending');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'queue_id', v_queue_row.id,
    'incident_id', v_incident_id,
    'operator_id', v_operator_id
  );
END;
$$;
