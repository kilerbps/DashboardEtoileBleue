
-- ============================================
-- Table 1: api_partners
-- ============================================
CREATE TABLE public.api_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  organization_type TEXT NOT NULL DEFAULT 'autre',
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT api_partners_org_type_check CHECK (organization_type IN ('ministere', 'ong', 'hopital', 'recherche', 'autre'))
);

ALTER TABLE public.api_partners ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage api_partners" ON public.api_partners
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

CREATE POLICY "api_partners viewable by operators" ON public.api_partners
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

CREATE POLICY "Service role full access api_partners" ON public.api_partners
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================
-- Table 2: api_keys
-- ============================================
CREATE TABLE public.api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES public.api_partners(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Production',
  environment TEXT NOT NULL DEFAULT 'live',
  is_active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT api_keys_env_check CHECK (environment IN ('live', 'test'))
);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage api_keys" ON public.api_keys
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

CREATE POLICY "api_keys viewable by operators" ON public.api_keys
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

CREATE POLICY "Service role full access api_keys" ON public.api_keys
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================
-- Table 3: api_key_scopes
-- ============================================
CREATE TABLE public.api_key_scopes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id UUID NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  filters JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.api_key_scopes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage api_key_scopes" ON public.api_key_scopes
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

CREATE POLICY "api_key_scopes viewable by operators" ON public.api_key_scopes
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

CREATE POLICY "Service role full access api_key_scopes" ON public.api_key_scopes
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================
-- Table 4: api_access_logs
-- ============================================
CREATE TABLE public.api_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id UUID REFERENCES public.api_keys(id) ON DELETE SET NULL,
  partner_id UUID REFERENCES public.api_partners(id) ON DELETE SET NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'GET',
  status_code INTEGER NOT NULL DEFAULT 200,
  response_time_ms INTEGER,
  records_returned INTEGER DEFAULT 0,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.api_access_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view api_access_logs" ON public.api_access_logs
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

CREATE POLICY "Service role full access api_access_logs" ON public.api_access_logs
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================
-- Table 5: api_data_catalog
-- ============================================
CREATE TABLE public.api_data_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_code TEXT NOT NULL UNIQUE,
  category_label TEXT NOT NULL,
  description TEXT,
  source_table TEXT NOT NULL,
  available_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_filters JSONB DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.api_data_catalog ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage api_data_catalog" ON public.api_data_catalog
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

CREATE POLICY "api_data_catalog viewable by operators" ON public.api_data_catalog
  FOR SELECT TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

CREATE POLICY "Service role full access api_data_catalog" ON public.api_data_catalog
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================
-- Seed: 14 data categories
-- ============================================
INSERT INTO public.api_data_catalog (category_code, category_label, description, source_table, available_fields, display_order) VALUES
('incidents', 'Incidents & Urgences', 'Incidents sanitaires : type, priorité, commune, statut, coordonnées GPS, timestamps', 'incidents', '["id","reference","type","title","priority","status","commune","ville","province","location_lat","location_lng","location_address","created_at","updated_at","resolved_at","incident_at"]', 1),
('dispatches', 'Dispatches & Interventions', 'Missions d''intervention : unité, statut, temps de réponse, durée', 'dispatches', '["id","incident_id","unit_id","status","dispatched_at","arrived_at","completed_at","notes"]', 2),
('call_stats', 'Statistiques d''Appels', 'Volume d''appels, durée moyenne, taux de réponse par commune', 'call_history', '["id","call_type","status","started_at","answered_at","ended_at","duration_seconds","commune","ville","province","has_video"]', 3),
('geolocation', 'Géolocalisation Temps Réel', 'Positions GPS des secouristes actifs : vitesse, cap, batterie', 'active_rescuers', '["id","user_id","lat","lng","accuracy","heading","speed","battery","status","updated_at"]', 4),
('structures', 'Structures Sanitaires', 'Hôpitaux, cliniques, centres de santé : capacité, lits disponibles, spécialités, localisation', 'health_structures', '["id","name","type","address","phone","lat","lng","capacity","available_beds","is_open","specialties","equipment","operating_hours"]', 5),
('zones_sante', 'Zones de Santé', 'Données démographiques et sanitaires par zone de santé : population, aires de santé, ESS', 'commune_health_data', '["id","commune_name","zone_sante_name","population","nb_aires_sante","nb_villages_avenues","nb_ess"]', 6),
('zones_ops', 'Zones Opérationnelles', 'Périmètres opérationnels, communes couvertes, statut', 'operational_zones', '["id","name","description","color","communes","is_active"]', 7),
('units', 'Unités Mobiles', 'Ambulances, véhicules d''intervention : type, statut, position, batterie', 'units', '["id","callsign","type","status","location_lat","location_lng","battery","heading","vehicle_type","vehicle_plate","last_location_update"]', 8),
('signalements', 'Signalements Citoyens', 'Signalements communautaires : catégorie, priorité, commune, statut', 'signalements', '["id","reference","category","title","priority","status","commune","ville","province","lat","lng","created_at"]', 9),
('personnel', 'Personnel (Anonymisé)', 'Effectifs par rôle, disponibilité, zone d''affectation (données anonymisées)', 'users_directory', '["role","zone","available","status","specialization","grade"]', 10),
('analytics', 'Statistiques Agrégées', 'KPI calculés : incidents/mois, temps moyen de réponse, taux de résolution par zone', 'incidents', '["type","priority","status","commune","created_at","resolved_at"]', 11),
('dhis2', 'Indicateurs DHIS2/SNIS', 'Mappings org units et data elements, historique des exports vers le SNIS', 'dhis2_export_log', '["id","period","export_type","status","values_sent","values_imported","values_updated","created_at"]', 12),
('call_queue_live', 'File d''Attente (Live)', 'Volume temps réel de la file d''attente, temps d''attente moyen', 'call_queue', '["id","channel_name","priority","status","category","created_at","estimated_wait_seconds","caller_lat","caller_lng"]', 13),
('field_reports', 'Rapports Terrain', 'Rapports des équipes de terrain : catégorie, sévérité, localisation', 'field_reports', '["id","category","severity","description","status","location_lat","location_lng","created_at"]', 14);
