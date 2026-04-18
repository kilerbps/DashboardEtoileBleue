-- Add hospital_data JSONB column to dispatches for admission workflow
ALTER TABLE public.dispatches
ADD COLUMN IF NOT EXISTS hospital_data jsonb DEFAULT '{}'::jsonb;

-- Add admission tracking columns for audit/reporting
ALTER TABLE public.dispatches
ADD COLUMN IF NOT EXISTS admission_recorded_at timestamptz,
ADD COLUMN IF NOT EXISTS admission_recorded_by uuid;

COMMENT ON COLUMN public.dispatches.hospital_data IS 'JSON data from hospital admission: arrivalMode, arrivalState, admissionService, triage, vitals, etc.';
COMMENT ON COLUMN public.dispatches.admission_recorded_at IS 'Timestamp when hospital recorded the admission';
COMMENT ON COLUMN public.dispatches.admission_recorded_by IS 'User who recorded the admission at the hospital';