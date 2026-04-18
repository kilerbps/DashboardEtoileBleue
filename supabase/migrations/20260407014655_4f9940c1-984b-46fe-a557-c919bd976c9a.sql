
-- 1. Add ownership column
ALTER TABLE public.signalements
ADD COLUMN IF NOT EXISTS submitted_by_auth_user_id uuid NULL;

-- 2. Create SECURITY DEFINER RPC for safe insertion
CREATE OR REPLACE FUNCTION public.create_signalement(
  p_reference text,
  p_title text,
  p_category text,
  p_description text DEFAULT NULL,
  p_citizen_name text DEFAULT NULL,
  p_citizen_phone text DEFAULT NULL,
  p_is_anonymous boolean DEFAULT false,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_commune text DEFAULT NULL,
  p_ville text DEFAULT 'Kinshasa',
  p_province text DEFAULT 'Kinshasa',
  p_priority text DEFAULT 'medium',
  p_structure_id uuid DEFAULT NULL,
  p_structure_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  new_ref text;
BEGIN
  -- Validate required fields
  IF p_reference IS NULL OR p_reference = '' THEN
    RAISE EXCEPTION 'reference is required';
  END IF;
  IF p_title IS NULL OR p_title = '' THEN
    RAISE EXCEPTION 'title is required';
  END IF;
  IF p_category IS NULL OR p_category = '' THEN
    RAISE EXCEPTION 'category is required';
  END IF;

  INSERT INTO public.signalements (
    reference, title, category, description,
    citizen_name, citizen_phone, is_anonymous,
    lat, lng, commune, ville, province,
    priority, structure_id, structure_name,
    submitted_by_auth_user_id, status
  ) VALUES (
    p_reference, p_title, p_category, p_description,
    p_citizen_name, p_citizen_phone, COALESCE(p_is_anonymous, false),
    p_lat, p_lng, p_commune, p_ville, p_province,
    COALESCE(p_priority, 'medium'), p_structure_id, p_structure_name,
    auth.uid(), 'nouveau'
  )
  RETURNING id, reference INTO new_id, new_ref;

  RETURN jsonb_build_object('id', new_id, 'reference', new_ref);
END;
$$;

-- 3. Grant execute to anon and authenticated
GRANT EXECUTE ON FUNCTION public.create_signalement(text,text,text,text,text,text,boolean,double precision,double precision,text,text,text,text,uuid,text) TO anon;
GRANT EXECUTE ON FUNCTION public.create_signalement(text,text,text,text,text,text,boolean,double precision,double precision,text,text,text,text,uuid,text) TO authenticated;

-- 4. Add SELECT policy for citizens based on submitted_by_auth_user_id
CREATE POLICY "Citizens can view own signalements by auth id"
ON public.signalements
FOR SELECT
TO authenticated
USING (submitted_by_auth_user_id = auth.uid());

-- 5. Add INSERT policy for signalement_media for anon and authenticated
CREATE POLICY "Authenticated users can insert signalement media"
ON public.signalement_media
FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Anonymous users can insert signalement media"
ON public.signalement_media
FOR INSERT
TO anon
WITH CHECK (true);

-- 6. Add SELECT policy on signalement_media for owners (via signalement ownership)
CREATE POLICY "Users can view own signalement media"
ON public.signalement_media
FOR SELECT
TO authenticated
USING (
  signalement_id IN (
    SELECT id FROM public.signalements
    WHERE submitted_by_auth_user_id = auth.uid()
  )
);
