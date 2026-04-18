
-- Step 1: Add language column to users_directory
ALTER TABLE public.users_directory ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'fr';

-- Step 2: Add missing columns to call_recordings
ALTER TABLE public.call_recordings ADD COLUMN IF NOT EXISTS channel_name TEXT;
ALTER TABLE public.call_recordings ADD COLUMN IF NOT EXISTS incident_id UUID;
ALTER TABLE public.call_recordings ADD COLUMN IF NOT EXISTS recorded_by UUID;

-- Step 3: Add rescuer_id to dispatches
ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS rescuer_id UUID;
