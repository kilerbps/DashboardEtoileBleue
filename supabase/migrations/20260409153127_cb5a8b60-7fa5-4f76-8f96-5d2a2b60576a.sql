
-- 1. Add hospital response columns to dispatches
ALTER TABLE public.dispatches
  ADD COLUMN IF NOT EXISTS hospital_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS hospital_responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS hospital_notes text;

-- 2. Allow hospitals to UPDATE their own dispatches (only hospital_status, hospital_notes, hospital_responded_at)
CREATE POLICY "hospital_update_own_dispatch"
  ON public.dispatches FOR UPDATE
  TO authenticated
  USING (
    assigned_structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    assigned_structure_id IN (
      SELECT hs.id FROM public.health_structures hs
      JOIN public.users_directory ud ON ud.id = hs.linked_user_id
      WHERE ud.auth_user_id = auth.uid()
    )
  );

-- 3. Allow hospitals to SELECT sos_responses for incidents they're assigned to
CREATE POLICY "hospital_select_sos_responses"
  ON public.sos_responses FOR SELECT
  TO authenticated
  USING (
    get_user_role(auth.uid()) = 'hopital'
    AND incident_id IN (
      SELECT d.incident_id FROM public.dispatches d
      WHERE d.assigned_structure_id IN (
        SELECT hs.id FROM public.health_structures hs
        JOIN public.users_directory ud ON ud.id = hs.linked_user_id
        WHERE ud.auth_user_id = auth.uid()
      )
    )
  );

-- 4. Allow hospitals to INSERT into sos_responses (for their own triage additions)
CREATE POLICY "hospital_insert_sos_responses"
  ON public.sos_responses FOR INSERT
  TO authenticated
  WITH CHECK (
    get_user_role(auth.uid()) = 'hopital'
    AND incident_id IN (
      SELECT d.incident_id FROM public.dispatches d
      WHERE d.assigned_structure_id IN (
        SELECT hs.id FROM public.health_structures hs
        JOIN public.users_directory ud ON ud.id = hs.linked_user_id
        WHERE ud.auth_user_id = auth.uid()
      )
    )
  );

-- 5. Allow hospitals to read call_history for their dispatched incidents
CREATE POLICY "hospital_select_call_history"
  ON public.call_history FOR SELECT
  TO authenticated
  USING (
    get_user_role(auth.uid()) = 'hopital'
    AND incident_id IN (
      SELECT d.incident_id FROM public.dispatches d
      WHERE d.assigned_structure_id IN (
        SELECT hs.id FROM public.health_structures hs
        JOIN public.users_directory ud ON ud.id = hs.linked_user_id
        WHERE ud.auth_user_id = auth.uid()
      )
    )
  );
