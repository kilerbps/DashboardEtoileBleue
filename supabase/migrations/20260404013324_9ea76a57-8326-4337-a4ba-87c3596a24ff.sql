
CREATE OR REPLACE FUNCTION public.auto_enrich_incident()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  matched_commune text;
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

  -- Auto-fill location_address with commune fallback if still NULL
  IF NEW.location_address IS NULL AND NEW.commune IS NOT NULL THEN
    NEW.location_address := 'Commune de ' || NEW.commune || ', Kinshasa';
  END IF;

  RETURN NEW;
END;
$$;
