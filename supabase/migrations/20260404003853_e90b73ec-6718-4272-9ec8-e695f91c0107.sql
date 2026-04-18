
-- First clean up any orphan rows where incident_id is NULL
DELETE FROM public.sos_responses WHERE incident_id IS NULL;

-- Make incident_id NOT NULL
ALTER TABLE public.sos_responses 
  ALTER COLUMN incident_id SET NOT NULL;

-- Create the UNIQUE constraint required by the upsert
ALTER TABLE public.sos_responses 
  ADD CONSTRAINT sos_responses_incident_question_unique 
  UNIQUE (incident_id, question_key);
