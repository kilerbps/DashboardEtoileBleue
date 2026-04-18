
-- Table sos_questions : configuration dynamique du questionnaire SOS
CREATE TABLE public.sos_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_key text UNIQUE NOT NULL,
  question_text text NOT NULL,
  question_type text NOT NULL DEFAULT 'single_choice',
  options jsonb DEFAULT '[]'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  is_required boolean NOT NULL DEFAULT false,
  category text NOT NULL DEFAULT 'triage',
  template text NOT NULL DEFAULT 'default',
  parent_question_key text DEFAULT NULL,
  show_if_answer jsonb DEFAULT NULL,
  translations jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Table audit
CREATE TABLE public.sos_questions_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL REFERENCES public.sos_questions(id) ON DELETE CASCADE,
  changed_by uuid DEFAULT NULL,
  old_value jsonb DEFAULT NULL,
  new_value jsonb DEFAULT NULL,
  action text NOT NULL DEFAULT 'update',
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- RLS on sos_questions
ALTER TABLE public.sos_questions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "SOS questions viewable by authenticated"
  ON public.sos_questions FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Operators can create SOS questions"
  ON public.sos_questions FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE POLICY "Operators can update SOS questions"
  ON public.sos_questions FOR UPDATE TO authenticated
  USING (true);

CREATE POLICY "Operators can delete SOS questions"
  ON public.sos_questions FOR DELETE TO authenticated
  USING (true);

-- RLS on audit
ALTER TABLE public.sos_questions_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Audit viewable by authenticated"
  ON public.sos_questions_audit FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "System can insert audit"
  ON public.sos_questions_audit FOR INSERT TO authenticated
  WITH CHECK (true);

-- Trigger: update updated_at
CREATE TRIGGER update_sos_questions_updated_at
  BEFORE UPDATE ON public.sos_questions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Trigger: audit trail on UPDATE
CREATE OR REPLACE FUNCTION public.audit_sos_question_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO public.sos_questions_audit (question_id, changed_by, old_value, new_value, action)
    VALUES (NEW.id, auth.uid(), to_jsonb(OLD), to_jsonb(NEW), 'update');
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.sos_questions_audit (question_id, changed_by, old_value, new_value, action)
    VALUES (OLD.id, auth.uid(), to_jsonb(OLD), NULL, 'delete');
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_audit_sos_questions
  AFTER UPDATE OR DELETE ON public.sos_questions
  FOR EACH ROW EXECUTE FUNCTION public.audit_sos_question_change();

-- Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.sos_questions;
