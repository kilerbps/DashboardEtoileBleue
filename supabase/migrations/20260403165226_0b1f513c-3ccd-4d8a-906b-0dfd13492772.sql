-- ACTION 1: Policy pour secouriste UPDATE dispatches
CREATE POLICY "secouriste_update_own_dispatch" ON public.dispatches
FOR UPDATE TO authenticated
USING (
  unit_id IN (
    SELECT assigned_unit_id FROM public.users_directory
    WHERE auth_user_id = auth.uid()
  )
)
WITH CHECK (
  unit_id IN (
    SELECT assigned_unit_id FROM public.users_directory
    WHERE auth_user_id = auth.uid()
  )
);

-- ACTION 1: Policy pour secouriste UPDATE incidents
CREATE POLICY "secouriste_update_assigned_incident" ON public.incidents
FOR UPDATE TO authenticated
USING (
  id IN (
    SELECT incident_id FROM public.dispatches
    WHERE unit_id IN (
      SELECT assigned_unit_id FROM public.users_directory
      WHERE auth_user_id = auth.uid()
    )
  )
);