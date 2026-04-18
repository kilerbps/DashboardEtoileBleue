
ALTER TABLE public.units DROP CONSTRAINT units_type_check;
ALTER TABLE public.units ADD CONSTRAINT units_type_check CHECK (type = ANY (ARRAY['police'::text, 'pompier'::text, 'medical'::text, 'ambulance'::text, 'fire'::text, 'rescue'::text, 'other'::text]));
