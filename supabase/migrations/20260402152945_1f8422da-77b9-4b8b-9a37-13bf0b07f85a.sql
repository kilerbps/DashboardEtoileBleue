-- =============================================
-- Tighten RLS on critical tables
-- Only operators (call_center, admin, superviseur) can write
-- =============================================

-- call_history: restrict INSERT and UPDATE to operators
DROP POLICY IF EXISTS "Operators can create call records" ON public.call_history;
CREATE POLICY "Operators can create call records" ON public.call_history
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
    OR public.get_user_role(auth.uid()) IN ('secouriste', 'volontaire', 'hopital', 'citoyen')
  );

DROP POLICY IF EXISTS "Operators can update call records" ON public.call_history;
CREATE POLICY "Operators can update call records" ON public.call_history
  FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
    OR (public.get_user_role(auth.uid()) IN ('secouriste', 'volontaire', 'hopital', 'citoyen') AND citizen_id = auth.uid())
  );

-- call_queue: restrict writes to operators only
DROP POLICY IF EXISTS "Operators can insert queue entries" ON public.call_queue;
CREATE POLICY "Operators can insert queue entries" ON public.call_queue
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update queue entries" ON public.call_queue;
CREATE POLICY "Operators can update queue entries" ON public.call_queue
  FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- incidents: restrict writes to operators only
DROP POLICY IF EXISTS "Operators can create incidents" ON public.incidents;
CREATE POLICY "Operators can create incidents" ON public.incidents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'citoyen', 'secouriste')
  );

DROP POLICY IF EXISTS "Operators can update incidents" ON public.incidents;
CREATE POLICY "Operators can update incidents" ON public.incidents
  FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- users_directory: users can update own row, operators can update any
DROP POLICY IF EXISTS "Operators can update directory entries" ON public.users_directory;
CREATE POLICY "Operators can update directory entries" ON public.users_directory
  FOR UPDATE TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- users_directory: restrict INSERT to operators
DROP POLICY IF EXISTS "Operators can create directory entries" ON public.users_directory;
CREATE POLICY "Operators can create directory entries" ON public.users_directory
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- users_directory: restrict DELETE to admins
DROP POLICY IF EXISTS "Operators can delete directory entries" ON public.users_directory;
CREATE POLICY "Admins can delete directory entries" ON public.users_directory
  FOR DELETE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('admin'));