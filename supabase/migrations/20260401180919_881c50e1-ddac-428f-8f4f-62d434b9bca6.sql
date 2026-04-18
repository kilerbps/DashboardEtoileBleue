
ALTER TABLE public.health_structures
  ADD COLUMN IF NOT EXISTS short_name text,
  ADD COLUMN IF NOT EXISTS official_name text,
  ADD COLUMN IF NOT EXISTS linked_user_id uuid;

CREATE OR REPLACE FUNCTION public.is_linked_structure(p_structure_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.health_structures hs
    JOIN public.users_directory ud ON ud.id = hs.linked_user_id
    WHERE hs.id = p_structure_id AND ud.auth_user_id = p_user_id
  )
$$;
