
-- ═══════════════════════════════════════════════════════════════
-- Migration: Support complet de l'application mobile citoyenne
-- ═══════════════════════════════════════════════════════════════

-- 1. Ajouter les colonnes médicales à users_directory
ALTER TABLE public.users_directory
  ADD COLUMN IF NOT EXISTS blood_type text,
  ADD COLUMN IF NOT EXISTS allergies text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS medical_history text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS medications text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS zone text,
  ADD COLUMN IF NOT EXISTS vehicle_id text,
  ADD COLUMN IF NOT EXISTS emergency_contact_name text,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone text;

-- 2. Ajouter les colonnes manquantes à incidents pour le flux mobile
ALTER TABLE public.incidents
  ADD COLUMN IF NOT EXISTS citizen_id uuid,
  ADD COLUMN IF NOT EXISTS media_type text DEFAULT 'photo',
  ADD COLUMN IF NOT EXISTS incident_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS ended_by text;

-- 3. Ajouter les colonnes manquantes à call_history pour le flux mobile
ALTER TABLE public.call_history
  ADD COLUMN IF NOT EXISTS citizen_id uuid,
  ADD COLUMN IF NOT EXISTS role text,
  ADD COLUMN IF NOT EXISTS location jsonb,
  ADD COLUMN IF NOT EXISTS triage_data jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ended_by text,
  ADD COLUMN IF NOT EXISTS agora_token text;
