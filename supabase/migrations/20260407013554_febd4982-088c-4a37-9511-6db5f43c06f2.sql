-- Allow any authenticated user (including citoyens) to insert signalements
CREATE POLICY "Allow authenticated users to create signalements"
ON public.signalements
FOR INSERT
TO authenticated
WITH CHECK (true);

-- Allow anonymous users to submit emergency signalements from mobile
CREATE POLICY "Allow anonymous users to create signalements"
ON public.signalements
FOR INSERT
TO anon
WITH CHECK (true);