
-- Fonction utilitaire pour updated_at
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- 1. PROFILES
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'operator' CHECK (role IN ('admin', 'operator', 'supervisor', 'dispatcher')),
  badge_number TEXT,
  avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline', 'busy', 'break')),
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Profiles viewable by authenticated" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. INCIDENTS
CREATE TYPE public.incident_priority AS ENUM ('critical', 'high', 'medium', 'low');
CREATE TYPE public.incident_status AS ENUM ('new', 'dispatched', 'in_progress', 'resolved', 'archived');
CREATE TABLE public.incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  priority incident_priority NOT NULL DEFAULT 'medium',
  status incident_status NOT NULL DEFAULT 'new',
  title TEXT NOT NULL,
  description TEXT,
  caller_name TEXT,
  caller_phone TEXT,
  location_address TEXT,
  location_lat DOUBLE PRECISION,
  location_lng DOUBLE PRECISION,
  assigned_operator_id UUID REFERENCES public.profiles(id),
  media_urls TEXT[] DEFAULT '{}',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ
);
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Incidents viewable by authenticated" ON public.incidents FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create incidents" ON public.incidents FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update incidents" ON public.incidents FOR UPDATE TO authenticated USING (true);
CREATE INDEX idx_incidents_status ON public.incidents(status);
CREATE INDEX idx_incidents_priority ON public.incidents(priority);
CREATE INDEX idx_incidents_created ON public.incidents(created_at DESC);
CREATE TRIGGER update_incidents_updated_at BEFORE UPDATE ON public.incidents FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. CALL_HISTORY
CREATE TYPE public.call_type AS ENUM ('incoming', 'outgoing', 'internal');
CREATE TYPE public.call_status AS ENUM ('ringing', 'active', 'completed', 'missed', 'failed');
CREATE TABLE public.call_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID REFERENCES public.incidents(id),
  operator_id UUID REFERENCES public.profiles(id),
  channel_name TEXT NOT NULL,
  call_type call_type NOT NULL DEFAULT 'incoming',
  status call_status NOT NULL DEFAULT 'ringing',
  caller_name TEXT,
  caller_phone TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  has_video BOOLEAN DEFAULT false,
  agora_uid INTEGER,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.call_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Call history viewable by authenticated" ON public.call_history FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create call records" ON public.call_history FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update call records" ON public.call_history FOR UPDATE TO authenticated USING (true);
CREATE INDEX idx_calls_operator ON public.call_history(operator_id);
CREATE INDEX idx_calls_incident ON public.call_history(incident_id);
CREATE INDEX idx_calls_started ON public.call_history(started_at DESC);

-- 4. CALL_RECORDINGS
CREATE TABLE public.call_recordings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id UUID NOT NULL REFERENCES public.call_history(id) ON DELETE CASCADE,
  file_url TEXT NOT NULL,
  file_type TEXT NOT NULL DEFAULT 'audio' CHECK (file_type IN ('audio', 'video', 'mixed')),
  duration_seconds INTEGER,
  file_size_bytes BIGINT,
  agora_resource_id TEXT,
  agora_sid TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.call_recordings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Recordings viewable by authenticated" ON public.call_recordings FOR SELECT TO authenticated USING (true);
CREATE POLICY "System can create recordings" ON public.call_recordings FOR INSERT TO authenticated WITH CHECK (true);
CREATE INDEX idx_recordings_call ON public.call_recordings(call_id);

-- 5. UNITS
CREATE TYPE public.unit_status AS ENUM ('available', 'dispatched', 'en_route', 'on_scene', 'returning', 'offline');
CREATE TABLE public.units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  callsign TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('ambulance', 'police', 'fire', 'rescue', 'medical', 'other')),
  status unit_status NOT NULL DEFAULT 'available',
  personnel TEXT[] DEFAULT '{}',
  location_lat DOUBLE PRECISION,
  location_lng DOUBLE PRECISION,
  last_location_update TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Units viewable by authenticated" ON public.units FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can update units" ON public.units FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Operators can create units" ON public.units FOR INSERT TO authenticated WITH CHECK (true);
CREATE INDEX idx_units_status ON public.units(status);
CREATE TRIGGER update_units_updated_at BEFORE UPDATE ON public.units FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 6. DISPATCHES
CREATE TABLE public.dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES public.units(id),
  dispatched_by UUID REFERENCES public.profiles(id),
  status TEXT NOT NULL DEFAULT 'dispatched' CHECK (status IN ('dispatched', 'en_route', 'on_scene', 'completed', 'cancelled')),
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  arrived_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.dispatches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Dispatches viewable by authenticated" ON public.dispatches FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create dispatches" ON public.dispatches FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update dispatches" ON public.dispatches FOR UPDATE TO authenticated USING (true);
CREATE INDEX idx_dispatches_incident ON public.dispatches(incident_id);
CREATE INDEX idx_dispatches_unit ON public.dispatches(unit_id);
CREATE TRIGGER update_dispatches_updated_at BEFORE UPDATE ON public.dispatches FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 7. CITIZEN_DIRECTORY
CREATE TABLE public.citizen_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  location_lat DOUBLE PRECISION,
  location_lng DOUBLE PRECISION,
  date_of_birth DATE,
  id_number TEXT,
  notes TEXT,
  call_count INTEGER DEFAULT 0,
  last_call_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.citizen_directory ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Directory viewable by authenticated" ON public.citizen_directory FOR SELECT TO authenticated USING (true);
CREATE POLICY "Operators can create entries" ON public.citizen_directory FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Operators can update entries" ON public.citizen_directory FOR UPDATE TO authenticated USING (true);
CREATE INDEX idx_citizen_phone ON public.citizen_directory(phone);
CREATE INDEX idx_citizen_name ON public.citizen_directory(full_name);
CREATE TRIGGER update_citizen_directory_updated_at BEFORE UPDATE ON public.citizen_directory FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.incidents;
ALTER PUBLICATION supabase_realtime ADD TABLE public.call_history;
ALTER PUBLICATION supabase_realtime ADD TABLE public.units;
ALTER PUBLICATION supabase_realtime ADD TABLE public.dispatches;
