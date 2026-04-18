CREATE TABLE public.field_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  unit_id UUID REFERENCES public.units(id),
  category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'low',
  description TEXT NOT NULL,
  location_lat DOUBLE PRECISION,
  location_lng DOUBLE PRECISION,
  status TEXT DEFAULT 'new',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_field_reports_user ON public.field_reports(user_id);
CREATE INDEX idx_field_reports_status ON public.field_reports(status);

ALTER TABLE public.field_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "secouriste_select_own_reports" ON public.field_reports
FOR SELECT TO authenticated
USING (user_id = auth.uid());

CREATE POLICY "secouriste_insert_reports" ON public.field_reports
FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

CREATE POLICY "admin_select_all_reports" ON public.field_reports
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users_directory
    WHERE auth_user_id = auth.uid()
    AND role IN ('admin', 'superviseur', 'call_center')
  )
);

ALTER PUBLICATION supabase_realtime ADD TABLE public.field_reports;
ALTER TABLE public.field_reports REPLICA IDENTITY FULL;