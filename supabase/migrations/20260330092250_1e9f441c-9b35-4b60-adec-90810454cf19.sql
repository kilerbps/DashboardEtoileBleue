CREATE OR REPLACE FUNCTION public.deduplicate_incident()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.citizen_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.incidents
    WHERE citizen_id = NEW.citizen_id
      AND status IN ('new', 'in_progress')
      AND created_at > now() - interval '30 seconds'
  ) THEN
    RAISE EXCEPTION 'Duplicate incident for citizen % within 30s', NEW.citizen_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_deduplicate_incident
  BEFORE INSERT ON public.incidents
  FOR EACH ROW EXECUTE FUNCTION public.deduplicate_incident();