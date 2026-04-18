
-- 1. Créer le bucket incident-media (public pour lecture)
INSERT INTO storage.buckets (id, name, public)
VALUES ('incident-media', 'incident-media', true)
ON CONFLICT (id) DO NOTHING;

-- 2. Politique Storage : lecture publique
CREATE POLICY "incident_media_public_read"
ON storage.objects FOR SELECT
USING (bucket_id = 'incident-media');

-- 3. Politique Storage : upload pour authentifiés
CREATE POLICY "incident_media_authenticated_upload"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'incident-media');

-- 4. Politique Storage : suppression par le propriétaire ou admin
CREATE POLICY "incident_media_delete_own"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'incident-media'
  AND (
    auth.uid()::text = (storage.foldername(name))[1]
    OR get_user_role(auth.uid()) IN ('admin', 'superviseur')
  )
);

-- 5. RLS incidents : secouristes assignés via dispatch peuvent UPDATE media_urls
CREATE POLICY "secouriste_update_incident_media"
ON public.incidents
FOR UPDATE
TO authenticated
USING (
  id IN (
    SELECT d.incident_id FROM dispatches d
    JOIN users_directory ud ON ud.assigned_unit_id = d.unit_id
    WHERE ud.auth_user_id = auth.uid()
      AND d.status NOT IN ('completed', 'cancelled')
  )
)
WITH CHECK (
  id IN (
    SELECT d.incident_id FROM dispatches d
    JOIN users_directory ud ON ud.assigned_unit_id = d.unit_id
    WHERE ud.auth_user_id = auth.uid()
      AND d.status NOT IN ('completed', 'cancelled')
  )
);
