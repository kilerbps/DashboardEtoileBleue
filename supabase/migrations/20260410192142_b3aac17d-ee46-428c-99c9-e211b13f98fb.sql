
-- =============================================
-- 1. TABLE: incident_assessments
-- =============================================
CREATE TABLE public.incident_assessments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  dispatch_id UUID NOT NULL REFERENCES public.dispatches(id) ON DELETE CASCADE,
  incident_id UUID REFERENCES public.incidents(id) ON DELETE SET NULL,
  assessed_by UUID NOT NULL,
  consciousness_level TEXT NOT NULL DEFAULT 'alert',
  breathing_status TEXT NOT NULL DEFAULT 'normal',
  pulse_status TEXT DEFAULT 'normal',
  severity_score INTEGER NOT NULL DEFAULT 1,
  injuries_description TEXT,
  initial_actions TEXT,
  evacuation_required BOOLEAN NOT NULL DEFAULT false,
  evacuation_reason TEXT,
  vital_signs JSONB DEFAULT '{}'::jsonb,
  notes TEXT,
  assessed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.incident_assessments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "secouriste_insert_own_assessment" ON public.incident_assessments
  FOR INSERT TO authenticated
  WITH CHECK (assessed_by = auth.uid());

CREATE POLICY "secouriste_select_own_assessment" ON public.incident_assessments
  FOR SELECT TO authenticated
  USING (assessed_by = auth.uid());

CREATE POLICY "secouriste_update_own_assessment" ON public.incident_assessments
  FOR UPDATE TO authenticated
  USING (assessed_by = auth.uid());

CREATE POLICY "operators_select_all_assessments" ON public.incident_assessments
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) = ANY(ARRAY['call_center','admin','superviseur']));

CREATE POLICY "hospital_select_linked_assessments" ON public.incident_assessments
  FOR SELECT TO authenticated
  USING (
    dispatch_id IN (
      SELECT d.id FROM dispatches d
      WHERE d.assigned_structure_id IN (
        SELECT hs.id FROM health_structures hs
        JOIN users_directory ud ON ud.id = hs.linked_user_id
        WHERE ud.auth_user_id = auth.uid()
      )
    )
  );

CREATE POLICY "service_role_assessments" ON public.incident_assessments
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX idx_assessments_dispatch ON public.incident_assessments(dispatch_id);
CREATE INDEX idx_assessments_incident ON public.incident_assessments(incident_id);

CREATE TRIGGER update_assessments_updated_at
  BEFORE UPDATE ON public.incident_assessments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =============================================
-- 2. TABLE: dispatch_timeline
-- =============================================
CREATE TABLE public.dispatch_timeline (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  dispatch_id UUID NOT NULL REFERENCES public.dispatches(id) ON DELETE CASCADE,
  incident_id UUID REFERENCES public.incidents(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL DEFAULT 'note',
  title TEXT NOT NULL,
  description TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_by UUID NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.dispatch_timeline ENABLE ROW LEVEL SECURITY;

CREATE POLICY "secouriste_insert_own_timeline" ON public.dispatch_timeline
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "secouriste_select_own_timeline" ON public.dispatch_timeline
  FOR SELECT TO authenticated
  USING (created_by = auth.uid());

CREATE POLICY "operators_select_all_timeline" ON public.dispatch_timeline
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) = ANY(ARRAY['call_center','admin','superviseur']));

CREATE POLICY "hospital_select_linked_timeline" ON public.dispatch_timeline
  FOR SELECT TO authenticated
  USING (
    dispatch_id IN (
      SELECT d.id FROM dispatches d
      WHERE d.assigned_structure_id IN (
        SELECT hs.id FROM health_structures hs
        JOIN users_directory ud ON ud.id = hs.linked_user_id
        WHERE ud.auth_user_id = auth.uid()
      )
    )
  );

CREATE POLICY "service_role_timeline" ON public.dispatch_timeline
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX idx_timeline_dispatch ON public.dispatch_timeline(dispatch_id);
CREATE INDEX idx_timeline_created ON public.dispatch_timeline(created_at DESC);

-- =============================================
-- 3. ADD dispatch_id to field_reports
-- =============================================
ALTER TABLE public.field_reports ADD COLUMN IF NOT EXISTS dispatch_id UUID REFERENCES public.dispatches(id) ON DELETE SET NULL;
ALTER TABLE public.field_reports ADD COLUMN IF NOT EXISTS incident_id UUID REFERENCES public.incidents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_field_reports_dispatch ON public.field_reports(dispatch_id);
CREATE INDEX IF NOT EXISTS idx_field_reports_incident ON public.field_reports(incident_id);

-- =============================================
-- 4. Enable realtime for timeline
-- =============================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.dispatch_timeline;
ALTER PUBLICATION supabase_realtime ADD TABLE public.incident_assessments;
