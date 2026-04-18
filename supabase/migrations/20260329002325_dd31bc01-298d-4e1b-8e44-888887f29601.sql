
-- Créer le bucket storage pour les médias d'incidents
INSERT INTO storage.buckets (id, name, public)
VALUES ('incidents', 'incidents', true)
ON CONFLICT (id) DO NOTHING;

-- Politique d'accès : les utilisateurs authentifiés peuvent uploader
CREATE POLICY "Authenticated users can upload incident media"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'incidents');

-- Politique de lecture publique
CREATE POLICY "Public can view incident media"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'incidents');
