
-- Create the signalements storage bucket (private)
INSERT INTO storage.buckets (id, name, public)
VALUES ('signalements', 'signalements', false)
ON CONFLICT (id) DO NOTHING;

-- Allow anon and authenticated to upload files
CREATE POLICY "Anyone can upload signalement media"
ON storage.objects
FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'signalements');

-- Allow anon and authenticated to read files in the bucket
CREATE POLICY "Anyone can read signalement media"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (bucket_id = 'signalements');
