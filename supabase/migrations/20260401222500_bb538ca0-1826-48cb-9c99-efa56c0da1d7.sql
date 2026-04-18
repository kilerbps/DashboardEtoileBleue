
-- Table operational_zones
CREATE TABLE public.operational_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  color text DEFAULT '#3B82F6',
  communes text[] NOT NULL DEFAULT '{}',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.operational_zones ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Zones viewable by authenticated" ON public.operational_zones FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create zones" ON public.operational_zones FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update zones" ON public.operational_zones FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Operators can delete zones" ON public.operational_zones FOR DELETE TO authenticated USING (true);

-- Table zone_units
CREATE TABLE public.zone_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id uuid NOT NULL REFERENCES public.operational_zones(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.units(id) ON DELETE CASCADE,
  assigned_at timestamptz DEFAULT now(),
  UNIQUE(zone_id, unit_id)
);

ALTER TABLE public.zone_units ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Zone units viewable by authenticated" ON public.zone_units FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can assign zone units" ON public.zone_units FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update zone units" ON public.zone_units FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Operators can remove zone units" ON public.zone_units FOR DELETE TO authenticated USING (true);

-- Add zone_id convenience column to units
ALTER TABLE public.units ADD COLUMN zone_id uuid REFERENCES public.operational_zones(id) ON DELETE SET NULL;

-- Trigger to sync units.zone_id from zone_units
CREATE OR REPLACE FUNCTION public.sync_unit_zone_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.units SET zone_id = NEW.zone_id WHERE id = NEW.unit_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    -- Set to the latest remaining zone or NULL
    UPDATE public.units SET zone_id = (
      SELECT zone_id FROM public.zone_units WHERE unit_id = OLD.unit_id ORDER BY assigned_at DESC LIMIT 1
    ) WHERE id = OLD.unit_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_sync_unit_zone
AFTER INSERT OR DELETE ON public.zone_units
FOR EACH ROW EXECUTE FUNCTION public.sync_unit_zone_id();

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.operational_zones;
ALTER PUBLICATION supabase_realtime ADD TABLE public.zone_units;
