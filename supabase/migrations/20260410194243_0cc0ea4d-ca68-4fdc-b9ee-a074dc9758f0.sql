CREATE POLICY "operators_update_field_reports"
ON public.field_reports
FOR UPDATE
TO authenticated
USING (get_user_role(auth.uid()) = ANY (ARRAY['admin'::text, 'superviseur'::text, 'call_center'::text]))
WITH CHECK (get_user_role(auth.uid()) = ANY (ARRAY['admin'::text, 'superviseur'::text, 'call_center'::text]));