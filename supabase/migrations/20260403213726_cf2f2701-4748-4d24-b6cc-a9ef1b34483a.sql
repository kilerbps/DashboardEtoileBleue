
-- Table 1 : Mapping des org units PABX ↔ DHIS2
CREATE TABLE public.dhis2_org_unit_mapping (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pabx_commune TEXT NOT NULL,
  pabx_zone_sante TEXT,
  dhis2_org_unit_uid TEXT NOT NULL,
  dhis2_org_unit_name TEXT,
  level INTEGER DEFAULT 4,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.dhis2_org_unit_mapping ENABLE ROW LEVEL SECURITY;

CREATE POLICY "DHIS2 org mapping viewable by authenticated"
  ON public.dhis2_org_unit_mapping FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Admins can manage DHIS2 org mapping"
  ON public.dhis2_org_unit_mapping FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

-- Table 2 : Mapping des data elements
CREATE TABLE public.dhis2_data_element_mapping (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pabx_indicator_code TEXT NOT NULL UNIQUE,
  pabx_indicator_label TEXT,
  dhis2_data_element_uid TEXT NOT NULL,
  dhis2_category_combo_uid TEXT,
  aggregation_type TEXT DEFAULT 'COUNT',
  source_table TEXT NOT NULL,
  source_query TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.dhis2_data_element_mapping ENABLE ROW LEVEL SECURITY;

CREATE POLICY "DHIS2 data element mapping viewable by authenticated"
  ON public.dhis2_data_element_mapping FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Admins can manage DHIS2 data element mapping"
  ON public.dhis2_data_element_mapping FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

-- Table 3 : Log des exports
CREATE TABLE public.dhis2_export_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period TEXT NOT NULL,
  org_unit_uid TEXT,
  org_unit_name TEXT,
  export_type TEXT DEFAULT 'aggregate',
  status TEXT DEFAULT 'pending',
  values_sent INTEGER DEFAULT 0,
  values_imported INTEGER DEFAULT 0,
  values_ignored INTEGER DEFAULT 0,
  values_updated INTEGER DEFAULT 0,
  error_message TEXT,
  response_data JSONB,
  exported_by UUID,
  started_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.dhis2_export_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "DHIS2 export log viewable by authenticated"
  ON public.dhis2_export_log FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Admins can manage DHIS2 export log"
  ON public.dhis2_export_log FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

CREATE POLICY "Service role can manage DHIS2 export log"
  ON public.dhis2_export_log FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
