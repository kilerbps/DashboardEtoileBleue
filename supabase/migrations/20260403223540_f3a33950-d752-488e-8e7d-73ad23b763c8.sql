
-- 1. Create commune_bounds lookup table
CREATE TABLE IF NOT EXISTS public.commune_bounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_name text NOT NULL UNIQUE,
  min_lng double precision NOT NULL,
  min_lat double precision NOT NULL,
  max_lng double precision NOT NULL,
  max_lat double precision NOT NULL
);

ALTER TABLE public.commune_bounds ENABLE ROW LEVEL SECURITY;

CREATE POLICY "commune_bounds_read_all" ON public.commune_bounds FOR SELECT USING (true);
CREATE POLICY "commune_bounds_service_role" ON public.commune_bounds FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Populate with Kinshasa commune bounding boxes
INSERT INTO public.commune_bounds (commune_name, min_lng, min_lat, max_lng, max_lat) VALUES
('Bandalungwa', 15.2718567, -4.3609805, 15.2962941, -4.3230663),
('Barumbu', 15.3148573, -4.3324373, 15.3365495, -4.3053299),
('Bumbu', 15.2826903, -4.3852898, 15.3054979, -4.3598829),
('Gombe', 15.2652011, -4.3277829, 15.3445113, -4.2962669),
('Kalamu', 15.3056072, -4.3693683, 15.3253665, -4.3297604),
('Kasa-Vubu', 15.2918053, -4.3520326, 15.3143662, -4.3315532),
('Kimbanseke', 15.3523783, -4.4871439, 15.4629909, -4.3962789),
('Kinshasa', 15.3027387, -4.3339911, 15.3210309, -4.3104843),
('Kintambo', 15.2592077, -4.3594746, 15.2796613, -4.3279259),
('Kisenso', 15.3138972, -4.4400943, 15.3638555, -4.3958284),
('Lemba', 15.3017188, -4.4341438, 15.3488146, -4.3733971),
('Limete', 15.3200492, -4.3873785, 15.3812046, -4.3210984),
('Lingwala', 15.2921689, -4.3370759, 15.3079295, -4.313038),
('Makala', 15.2985658, -4.4004113, 15.3200492, -4.3655179),
('Maluku', 15.5051079, -5.0325362, 16.5341019, -3.9276112),
('Masina', 15.3610158, -4.4053531, 15.4276275, -4.326335),
('Matete', 15.3361825, -4.3987373, 15.3665196, -4.3789984),
('Mont Ngafula', 15.1298422, -4.6488934, 15.4083736, -4.3403578),
('N''djili', 15.3600454, -4.4261105, 15.3899714, -4.3872778),
('Ngaba', 15.3148534, -4.3927067, 15.3331424, -4.3693683),
('Ngaliema', 15.1914352, -4.4338476, 15.2814768, -4.3170465),
('Ngiri-Ngiri', 15.2878655, -4.3658097, 15.3105796, -4.3480012),
('Nsele', 15.3491636, -4.5890838, 15.7154515, -4.1120831),
('Selembao', 15.2564524, -4.4419097, 15.3012338, -4.3598829)
ON CONFLICT (commune_name) DO NOTHING;

-- 2. Create auto_enrich_incident function
CREATE OR REPLACE FUNCTION public.auto_enrich_incident()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  matched_commune text;
  smallest_area double precision := 999999;
  current_area double precision;
BEGIN
  -- Auto-set incident_at if null
  IF NEW.incident_at IS NULL THEN
    NEW.incident_at := COALESCE(NEW.created_at, now());
  END IF;

  -- Auto-determine commune from GPS coordinates (smallest bounding box match)
  IF NEW.commune IS NULL AND NEW.location_lat IS NOT NULL AND NEW.location_lng IS NOT NULL THEN
    SELECT cb.commune_name INTO matched_commune
    FROM public.commune_bounds cb
    WHERE NEW.location_lng >= cb.min_lng
      AND NEW.location_lng <= cb.max_lng
      AND NEW.location_lat >= cb.min_lat
      AND NEW.location_lat <= cb.max_lat
    ORDER BY (cb.max_lng - cb.min_lng) * (cb.max_lat - cb.min_lat) ASC
    LIMIT 1;

    IF matched_commune IS NOT NULL THEN
      NEW.commune := matched_commune;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Create the trigger (BEFORE INSERT and UPDATE)
DROP TRIGGER IF EXISTS trg_auto_enrich_incident ON public.incidents;
CREATE TRIGGER trg_auto_enrich_incident
  BEFORE INSERT ON public.incidents
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_enrich_incident();

-- 3. Replace on_incident_resolved to also set resolved_at
CREATE OR REPLACE FUNCTION public.on_incident_resolved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.status IN ('resolved', 'archived', 'ended') AND OLD.status NOT IN ('resolved', 'archived', 'ended') THEN
    -- Set resolved_at timestamp
    IF NEW.resolved_at IS NULL THEN
      NEW.resolved_at := now();
    END IF;

    -- Close queue entries
    UPDATE public.call_queue
    SET status = 'completed', completed_at = now()
    WHERE incident_id = NEW.id
      AND status IN ('waiting', 'assigned', 'answered');
  END IF;
  RETURN NEW;
END;
$$;
