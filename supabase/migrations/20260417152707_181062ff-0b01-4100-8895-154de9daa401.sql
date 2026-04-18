-- 1. Trigger function: notify patient on hospital_data.status transitions
CREATE OR REPLACE FUNCTION public.notify_patient_hospital_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _supabase_url text;
  _anon_key text;
  _new_status text;
  _old_status text;
BEGIN
  _new_status := NEW.hospital_data->>'status';
  _old_status := COALESCE(OLD.hospital_data->>'status', '');

  IF _new_status IS NULL OR _new_status = _old_status THEN
    RETURN NEW;
  END IF;

  IF _new_status NOT IN ('admis','triage','prise_en_charge','monitoring','termine') THEN
    RETURN NEW;
  END IF;

  SELECT current_setting('app.settings.supabase_url', true) INTO _supabase_url;
  SELECT current_setting('app.settings.supabase_anon_key', true) INTO _anon_key;

  IF _supabase_url IS NULL OR _anon_key IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := rtrim(_supabase_url, '/') || '/functions/v1/send-patient-hospital-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || _anon_key
    ),
    body := jsonb_build_object(
      'record', to_jsonb(NEW),
      'old_record', to_jsonb(OLD)
    )
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'notify_patient_hospital_status failed: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_patient_hospital_status ON public.dispatches;
CREATE TRIGGER trg_notify_patient_hospital_status
AFTER UPDATE OF hospital_data ON public.dispatches
FOR EACH ROW
EXECUTE FUNCTION public.notify_patient_hospital_status();

-- 2. RLS: allow citizens to read their own dispatch_timeline
DROP POLICY IF EXISTS "citizen_select_own_timeline" ON public.dispatch_timeline;
CREATE POLICY "citizen_select_own_timeline"
ON public.dispatch_timeline
FOR SELECT
TO authenticated
USING (
  incident_id IN (
    SELECT id FROM public.incidents WHERE citizen_id = auth.uid()
  )
);

-- 3. RLS: allow citizens to read assessments for their own incidents
DROP POLICY IF EXISTS "citizen_select_own_assessment" ON public.incident_assessments;
CREATE POLICY "citizen_select_own_assessment"
ON public.incident_assessments
FOR SELECT
TO authenticated
USING (
  incident_id IN (
    SELECT id FROM public.incidents WHERE citizen_id = auth.uid()
  )
);

-- 4. RLS: allow citizens to read their own dispatches (full hospital_data)
DROP POLICY IF EXISTS "citizen_select_own_dispatches" ON public.dispatches;
CREATE POLICY "citizen_select_own_dispatches"
ON public.dispatches
FOR SELECT
TO authenticated
USING (
  incident_id IN (
    SELECT id FROM public.incidents WHERE citizen_id = auth.uid()
  )
);

-- 5. RLS: allow citizens to read final hospital_reports of their own incidents
DROP POLICY IF EXISTS "citizen_select_own_hospital_reports" ON public.hospital_reports;
CREATE POLICY "citizen_select_own_hospital_reports"
ON public.hospital_reports
FOR SELECT
TO authenticated
USING (
  incident_id IN (
    SELECT id FROM public.incidents WHERE citizen_id = auth.uid()
  )
);