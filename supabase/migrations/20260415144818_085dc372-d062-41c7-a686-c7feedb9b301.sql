
-- Phase 3: Table centralisée pour la configuration SIP/PBX
-- Un seul enregistrement (singleton), modifiable par admin, lisible par les opérateurs

CREATE TABLE public.sip_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wss_url text NOT NULL DEFAULT 'wss://192.168.1.200:8089/ws',
  sip_domain text NOT NULL DEFAULT '192.168.1.200',
  display_name text NOT NULL DEFAULT 'PABX Étoile Bleue',
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.sip_config ENABLE ROW LEVEL SECURITY;

-- Admins have full control
CREATE POLICY "admin_all_sip_config" ON public.sip_config
  FOR ALL TO authenticated
  USING (public.get_user_role(auth.uid()) = 'admin')
  WITH CHECK (public.get_user_role(auth.uid()) = 'admin');

-- Operators can read the config
CREATE POLICY "operators_read_sip_config" ON public.sip_config
  FOR SELECT TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('call_center', 'superviseur'));

-- Insert default row
INSERT INTO public.sip_config (wss_url, sip_domain, display_name, enabled) 
VALUES ('wss://192.168.1.200:8089/ws', '192.168.1.200', 'PABX Étoile Bleue', false);

-- Phase 4: Add 'pbx' call_type to enum
ALTER TYPE public.call_type ADD VALUE IF NOT EXISTS 'pbx';
