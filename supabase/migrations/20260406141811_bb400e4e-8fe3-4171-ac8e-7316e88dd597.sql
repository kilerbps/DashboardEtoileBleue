
CREATE TABLE public.cell_towers_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mcc integer NOT NULL,
  mnc integer NOT NULL,
  lac integer NOT NULL,
  cellid integer NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  radio text NOT NULL DEFAULT 'GSM',
  range integer DEFAULT 1000,
  samples integer DEFAULT 0,
  average_signal_strength integer DEFAULT 0,
  fetched_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (mcc, mnc, lac, cellid)
);

CREATE INDEX idx_cell_towers_cache_bbox ON public.cell_towers_cache (lat, lng);

ALTER TABLE public.cell_towers_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read cell towers cache"
  ON public.cell_towers_cache FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Service role full access cell_towers_cache"
  ON public.cell_towers_cache FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Daily quota counter table
CREATE TABLE public.opencellid_quota (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_date date NOT NULL DEFAULT CURRENT_DATE UNIQUE,
  request_count integer NOT NULL DEFAULT 0,
  updated_at timestamp with time zone DEFAULT now()
);

ALTER TABLE public.opencellid_quota ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role only opencellid_quota"
  ON public.opencellid_quota FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
