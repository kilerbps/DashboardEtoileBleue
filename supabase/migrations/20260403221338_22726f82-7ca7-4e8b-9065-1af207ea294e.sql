
-- Fix api_partners: add call_center to ALL policy
DROP POLICY IF EXISTS "Admins can do everything on api_partners" ON public.api_partners;
DROP POLICY IF EXISTS "Admins can manage api_partners" ON public.api_partners;
CREATE POLICY "Admins and operators can manage api_partners" ON public.api_partners
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

-- Fix api_keys: add call_center to ALL policy
DROP POLICY IF EXISTS "Admins can manage api_keys" ON public.api_keys;
CREATE POLICY "Admins and operators can manage api_keys" ON public.api_keys
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

-- Fix api_key_scopes: add call_center to ALL policy
DROP POLICY IF EXISTS "Admins can manage api_key_scopes" ON public.api_key_scopes;
CREATE POLICY "Admins and operators can manage api_key_scopes" ON public.api_key_scopes
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));

-- Fix api_data_catalog: add call_center to ALL policy
DROP POLICY IF EXISTS "Admins can manage api_data_catalog" ON public.api_data_catalog;
CREATE POLICY "Admins and operators can manage api_data_catalog" ON public.api_data_catalog
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur', 'call_center'));
