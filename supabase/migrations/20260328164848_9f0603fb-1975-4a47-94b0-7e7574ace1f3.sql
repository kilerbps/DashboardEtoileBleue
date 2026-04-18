
-- 1. Create the user_role enum
CREATE TYPE public.user_role AS ENUM (
  'citoyen', 'secouriste', 'call_center', 
  'hopital', 'volontaire', 'superviseur', 'admin'
);

-- 2. Create the unified users_directory table
CREATE TABLE public.users_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  role user_role NOT NULL DEFAULT 'citoyen',
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  grade TEXT,
  matricule TEXT,
  type TEXT,
  specialization TEXT,
  assigned_unit_id UUID REFERENCES public.units(id) ON DELETE SET NULL,
  available BOOLEAN DEFAULT true,
  pin_code TEXT,
  agent_login_id TEXT,
  credentials_sent BOOLEAN DEFAULT false,
  date_of_birth DATE,
  address TEXT,
  id_number TEXT,
  call_count INTEGER DEFAULT 0,
  last_call_at TIMESTAMPTZ,
  notes TEXT,
  photo_url TEXT,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Enable RLS
ALTER TABLE public.users_directory ENABLE ROW LEVEL SECURITY;

-- 4. RLS policies
CREATE POLICY "Users directory viewable by authenticated"
  ON public.users_directory FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Operators can create directory entries"
  ON public.users_directory FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE POLICY "Operators can update directory entries"
  ON public.users_directory FOR UPDATE TO authenticated
  USING (true);

CREATE POLICY "Operators can delete directory entries"
  ON public.users_directory FOR DELETE TO authenticated
  USING (true);

-- 5. Updated_at trigger
CREATE TRIGGER update_users_directory_updated_at
  BEFORE UPDATE ON public.users_directory
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 6. Migrate data from agents
INSERT INTO public.users_directory (
  role, first_name, last_name, phone, grade, matricule, type, specialization,
  assigned_unit_id, available, pin_code, agent_login_id, credentials_sent,
  photo_url, created_at, updated_at
)
SELECT 
  'secouriste'::user_role, first_name, last_name, phone, grade, matricule, type, specialization,
  assigned_unit_id, available, pin_code, agent_login_id, credentials_sent,
  photo_url, created_at, updated_at
FROM public.agents;

-- 7. Migrate data from citizen_directory
INSERT INTO public.users_directory (
  role, first_name, last_name, phone, email, date_of_birth, address,
  id_number, call_count, last_call_at, notes, created_at, updated_at
)
SELECT 
  'citoyen'::user_role,
  SPLIT_PART(full_name, ' ', 1),
  CASE WHEN POSITION(' ' IN full_name) > 0 THEN SUBSTRING(full_name FROM POSITION(' ' IN full_name) + 1) ELSE '' END,
  phone, email, date_of_birth, address,
  id_number, call_count, last_call_at, notes, created_at, updated_at
FROM public.citizen_directory;

-- 8. Migrate data from profiles
INSERT INTO public.users_directory (
  auth_user_id, role, first_name, last_name, phone, email, matricule,
  photo_url, status, created_at, updated_at
)
SELECT 
  p.user_id,
  CASE 
    WHEN p.role = 'admin' THEN 'admin'::user_role
    WHEN p.role = 'supervisor' THEN 'superviseur'::user_role
    ELSE 'call_center'::user_role
  END,
  SPLIT_PART(p.full_name, ' ', 1),
  CASE WHEN POSITION(' ' IN p.full_name) > 0 THEN SUBSTRING(p.full_name FROM POSITION(' ' IN p.full_name) + 1) ELSE '' END,
  p.phone,
  u.email,
  p.badge_number,
  p.avatar_url,
  p.status,
  p.created_at,
  p.updated_at
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.user_id;

-- 9. Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.users_directory;
