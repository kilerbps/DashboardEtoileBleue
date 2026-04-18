
-- ============================================================
-- 1. AGENTS TABLE (field agents, separate from operator profiles)
-- ============================================================
CREATE TABLE public.agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL,
  last_name text NOT NULL,
  grade text NOT NULL DEFAULT 'Agent',
  type text NOT NULL DEFAULT 'police', -- police, pompier, medical
  phone text NOT NULL,
  matricule text NOT NULL,
  specialization text DEFAULT 'Général',
  available boolean DEFAULT true,
  assigned_unit_id uuid REFERENCES public.units(id) ON DELETE SET NULL,
  photo_url text,
  date_joined date DEFAULT CURRENT_DATE,
  pin_code text,
  agent_login_id text,
  credentials_sent boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Agents viewable by authenticated" ON public.agents FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create agents" ON public.agents FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update agents" ON public.agents FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Operators can delete agents" ON public.agents FOR DELETE TO authenticated USING (true);

CREATE TRIGGER set_agents_updated_at BEFORE UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- 2. HEALTH_STRUCTURES TABLE
-- ============================================================
CREATE TABLE public.health_structures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text NOT NULL DEFAULT 'hopital', -- hopital, centre_sante, maternite, pharmacie, police, pompier, base_emu
  lat double precision,
  lng double precision,
  address text NOT NULL,
  phone text NOT NULL,
  capacity integer DEFAULT 0,
  available_beds integer DEFAULT 0,
  operating_hours text DEFAULT '24h/24',
  specialties text[] DEFAULT '{}',
  equipment text[] DEFAULT '{}',
  is_open boolean DEFAULT true,
  contact_person text,
  rating integer,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.health_structures ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Structures viewable by authenticated" ON public.health_structures FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create structures" ON public.health_structures FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update structures" ON public.health_structures FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Operators can delete structures" ON public.health_structures FOR DELETE TO authenticated USING (true);

CREATE TRIGGER set_structures_updated_at BEFORE UPDATE ON public.health_structures FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- 3. SIGNALEMENTS TABLE
-- ============================================================
CREATE TABLE public.signalements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  description text,
  citizen_name text,
  citizen_phone text,
  is_anonymous boolean DEFAULT false,
  province text NOT NULL DEFAULT 'Kinshasa',
  ville text NOT NULL DEFAULT 'Kinshasa',
  commune text,
  lat double precision,
  lng double precision,
  structure_name text,
  structure_id uuid REFERENCES public.health_structures(id) ON DELETE SET NULL,
  priority text NOT NULL DEFAULT 'moyenne', -- critique, haute, moyenne, basse
  status text NOT NULL DEFAULT 'nouveau', -- nouveau, en_cours, enquete, resolu, classe, transfere
  assigned_to text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.signalements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signalements viewable by authenticated" ON public.signalements FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create signalements" ON public.signalements FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update signalements" ON public.signalements FOR UPDATE TO authenticated USING (true);

CREATE TRIGGER set_signalements_updated_at BEFORE UPDATE ON public.signalements FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Signalement media
CREATE TABLE public.signalement_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signalement_id uuid NOT NULL REFERENCES public.signalements(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'image', -- image, video, audio
  url text NOT NULL,
  thumbnail text,
  duration integer,
  filename text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.signalement_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Media viewable by authenticated" ON public.signalement_media FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create media" ON public.signalement_media FOR INSERT TO authenticated WITH CHECK (true);

-- Signalement notes
CREATE TABLE public.signalement_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signalement_id uuid NOT NULL REFERENCES public.signalements(id) ON DELETE CASCADE,
  author text NOT NULL,
  text text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.signalement_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Notes viewable by authenticated" ON public.signalement_notes FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create notes" ON public.signalement_notes FOR INSERT TO authenticated WITH CHECK (true);

-- ============================================================
-- 4. ADD MISSING COLUMNS TO UNITS TABLE
-- ============================================================
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS heading integer DEFAULT 0;
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS agent_name text DEFAULT 'Non assigné';
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS battery integer DEFAULT 100;
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS network text DEFAULT '4G';
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS app_version text DEFAULT '3.2.1';
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS tablet_id text;
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS vehicle_type text;
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS vehicle_plate text;

-- ============================================================
-- 5. STORAGE BUCKET FOR AVATARS
-- ============================================================
INSERT INTO storage.buckets (id, name, public) VALUES ('avatars', 'avatars', true);

CREATE POLICY "Avatar images viewable by everyone" ON storage.objects FOR SELECT USING (bucket_id = 'avatars');
CREATE POLICY "Authenticated users can upload avatars" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars');
CREATE POLICY "Authenticated users can update avatars" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'avatars');

-- ============================================================
-- 6. ENABLE REALTIME ON NEW TABLES
-- ============================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.agents;
ALTER PUBLICATION supabase_realtime ADD TABLE public.health_structures;
ALTER PUBLICATION supabase_realtime ADD TABLE public.signalements;
ALTER PUBLICATION supabase_realtime ADD TABLE public.citizen_directory;
