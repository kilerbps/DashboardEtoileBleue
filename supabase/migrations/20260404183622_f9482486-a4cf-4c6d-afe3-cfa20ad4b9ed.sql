ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_id uuid;
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_name text;
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_lat double precision;
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_lng double precision;
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_phone text;
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_address text;
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS assigned_structure_type text;