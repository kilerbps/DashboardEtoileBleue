
-- Function to sync rescuer telemetry to assigned unit
CREATE OR REPLACE FUNCTION public.sync_rescuer_to_unit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.units
  SET location_lat = NEW.lat,
      location_lng = NEW.lng,
      battery = COALESCE(NEW.battery, battery),
      status = CASE 
        WHEN NEW.status = 'active' THEN 'available'::unit_status
        WHEN NEW.status = 'en_intervention' THEN 'dispatched'::unit_status
        WHEN NEW.status = 'en_route' THEN 'en_route'::unit_status
        WHEN NEW.status = 'on_scene' THEN 'on_scene'::unit_status
        WHEN NEW.status = 'offline' THEN 'offline'::unit_status
        ELSE status
      END,
      last_location_update = now(),
      heading = COALESCE(NEW.heading::integer, heading),
      updated_at = now()
  WHERE id = (
    SELECT assigned_unit_id FROM public.users_directory
    WHERE auth_user_id = NEW.user_id AND assigned_unit_id IS NOT NULL
    LIMIT 1
  );
  RETURN NEW;
END;
$$;

-- Trigger on active_rescuers table
CREATE TRIGGER trg_sync_rescuer_to_unit
  AFTER INSERT OR UPDATE ON public.active_rescuers
  FOR EACH ROW EXECUTE FUNCTION public.sync_rescuer_to_unit();
