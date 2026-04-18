CREATE UNIQUE INDEX IF NOT EXISTS idx_sos_responses_incident_question 
ON public.sos_responses (incident_id, question_key) 
WHERE incident_id IS NOT NULL;