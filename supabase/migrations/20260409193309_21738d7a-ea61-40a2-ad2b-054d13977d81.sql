
-- 1. Hospital reports table
CREATE TABLE public.hospital_reports (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  dispatch_id UUID NOT NULL REFERENCES public.dispatches(id) ON DELETE CASCADE,
  incident_id UUID REFERENCES public.incidents(id),
  structure_id UUID REFERENCES public.health_structures(id),
  report_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary TEXT,
  sent_by UUID,
  sent_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.hospital_reports ENABLE ROW LEVEL SECURITY;

-- Hospital can insert reports for their own dispatches
CREATE POLICY "hospital_insert_own_reports" ON public.hospital_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  );

-- Hospital can view their own reports
CREATE POLICY "hospital_select_own_reports" ON public.hospital_reports
  FOR SELECT TO authenticated
  USING (
    structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  );

-- Operators can view all reports
CREATE POLICY "operators_select_all_reports" ON public.hospital_reports
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- Service role full access
CREATE POLICY "service_role_hospital_reports" ON public.hospital_reports
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Index for fast lookups
CREATE INDEX idx_hospital_reports_dispatch ON public.hospital_reports(dispatch_id);
CREATE INDEX idx_hospital_reports_structure ON public.hospital_reports(structure_id);

-- 2. Hospital constraints table
CREATE TABLE public.hospital_constraints (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  structure_id UUID NOT NULL REFERENCES public.health_structures(id) ON DELETE CASCADE,
  constraint_type TEXT NOT NULL DEFAULT 'autre',
  severity TEXT NOT NULL DEFAULT 'medium',
  description TEXT,
  is_resolved BOOLEAN NOT NULL DEFAULT false,
  resolved_at TIMESTAMP WITH TIME ZONE,
  resolved_by UUID,
  reported_by UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.hospital_constraints ENABLE ROW LEVEL SECURITY;

-- Hospital can insert their own constraints
CREATE POLICY "hospital_insert_own_constraints" ON public.hospital_constraints
  FOR INSERT TO authenticated
  WITH CHECK (
    structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  );

-- Hospital can update their own constraints
CREATE POLICY "hospital_update_own_constraints" ON public.hospital_constraints
  FOR UPDATE TO authenticated
  USING (
    structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  );

-- Hospital can view their own constraints
CREATE POLICY "hospital_select_own_constraints" ON public.hospital_constraints
  FOR SELECT TO authenticated
  USING (
    structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  );

-- Operators can view all constraints
CREATE POLICY "operators_select_all_constraints" ON public.hospital_constraints
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- Service role full access
CREATE POLICY "service_role_hospital_constraints" ON public.hospital_constraints
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX idx_hospital_constraints_structure ON public.hospital_constraints(structure_id);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.hospital_reports;
ALTER PUBLICATION supabase_realtime ADD TABLE public.hospital_constraints;
