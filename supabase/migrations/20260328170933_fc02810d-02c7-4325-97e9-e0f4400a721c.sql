
-- Étape 1: Ajouter les colonnes manquantes à users_directory
ALTER TABLE public.users_directory
  ADD COLUMN IF NOT EXISTS is_on_call boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS active_call_id text,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS must_change_password boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS specialties text[] DEFAULT '{}';

-- Étape 2: Migrer les données de présence depuis profiles vers users_directory
UPDATE public.users_directory ud
SET 
  is_on_call = p.is_on_call,
  active_call_id = p.active_call_id,
  last_seen_at = p.last_seen_at,
  must_change_password = p.must_change_password,
  specialties = p.specialties,
  status = p.status
FROM public.profiles p
WHERE ud.auth_user_id = p.user_id;

-- Étape 3: Remplacer le trigger handle_new_user
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  INSERT INTO public.users_directory (auth_user_id, first_name, last_name, role, status, email)
  VALUES (
    NEW.id,
    split_part(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email), ' ', 1),
    COALESCE(nullif(substring(COALESCE(NEW.raw_user_meta_data->>'full_name','') from position(' ' in COALESCE(NEW.raw_user_meta_data->>'full_name',''))+1), ''), ''),
    COALESCE(NEW.raw_user_meta_data->>'role', 'call_center')::user_role,
    'online',
    NEW.email
  );
  RETURN NEW;
END; $$;

-- Étape 4: Supprimer les anciennes tables
DROP TABLE IF EXISTS public.agents CASCADE;
DROP TABLE IF EXISTS public.citizen_directory CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;
