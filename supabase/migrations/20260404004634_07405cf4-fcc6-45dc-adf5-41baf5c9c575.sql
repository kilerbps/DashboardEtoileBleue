
CREATE OR REPLACE FUNCTION public.recalculate_incident_priority()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  total_score integer;
  new_priority text;
  target_incident_id uuid;
BEGIN
  target_incident_id := NEW.incident_id;
  
  SELECT COALESCE(SUM(
    CASE 
      WHEN sr.answer IS NOT NULL THEN
        COALESCE((
          SELECT (opt->>'weight')::integer
          FROM sos_questions sq, jsonb_array_elements(sq.options::jsonb) AS opt
          WHERE sq.question_key = sr.question_key
            AND opt->>'label' = sr.answer
          LIMIT 1
        ), 0)
      ELSE 0
    END
  ), 0) INTO total_score
  FROM sos_responses sr
  WHERE sr.incident_id = target_incident_id;

  new_priority := CASE
    WHEN total_score >= 10 THEN 'critical'
    WHEN total_score >= 5  THEN 'high'
    ELSE 'medium'
  END;

  UPDATE incidents SET priority = new_priority::incident_priority
  WHERE id = target_incident_id AND priority::text != new_priority;

  UPDATE call_queue SET priority = new_priority
  WHERE incident_id = target_incident_id
    AND status IN ('waiting', 'assigned')
    AND priority != new_priority;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_recalculate_priority
AFTER INSERT OR UPDATE ON public.sos_responses
FOR EACH ROW EXECUTE FUNCTION public.recalculate_incident_priority();
