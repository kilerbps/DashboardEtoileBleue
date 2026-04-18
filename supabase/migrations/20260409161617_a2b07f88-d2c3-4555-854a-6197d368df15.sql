
-- 1. Allow hospitals to SELECT units assigned to their dispatches
CREATE POLICY "hospital_select_assigned_units"
  ON public.units FOR SELECT
  TO authenticated
  USING (
    get_user_role(auth.uid()) = 'hopital'
    AND id IN (
      SELECT d.unit_id FROM public.dispatches d
      WHERE d.assigned_structure_id IN (
        SELECT hs.id FROM public.health_structures hs
        JOIN public.users_directory ud ON ud.id = hs.linked_user_id
        WHERE ud.auth_user_id = auth.uid()
      )
      AND d.status NOT IN ('completed', 'cancelled')
    )
  );

-- 2. Allow hospitals to SELECT active_rescuers for units assigned to their dispatches
CREATE POLICY "hospital_select_active_rescuers"
  ON public.active_rescuers FOR SELECT
  TO authenticated
  USING (
    get_user_role(auth.uid()) = 'hopital'
    AND user_id IN (
      SELECT ud2.auth_user_id FROM public.users_directory ud2
      WHERE ud2.assigned_unit_id IN (
        SELECT d.unit_id FROM public.dispatches d
        WHERE d.assigned_structure_id IN (
          SELECT hs.id FROM public.health_structures hs
          JOIN public.users_directory ud ON ud.id = hs.linked_user_id
          WHERE ud.auth_user_id = auth.uid()
        )
        AND d.status NOT IN ('completed', 'cancelled')
      )
    )
  );
