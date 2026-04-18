
CREATE TABLE public.commune_health_data (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_name text NOT NULL UNIQUE,
  zone_sante_name text NOT NULL,
  nb_aires_sante integer NOT NULL DEFAULT 0,
  nb_villages_avenues integer NOT NULL DEFAULT 0,
  population integer NOT NULL DEFAULT 0,
  nb_ess integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE public.commune_health_data ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Health data viewable by authenticated"
ON public.commune_health_data
FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Operators can manage health data"
ON public.commune_health_data
FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);
