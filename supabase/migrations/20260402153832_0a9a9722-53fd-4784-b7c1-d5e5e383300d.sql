
-- ============================================================================
-- Phase 1 Amélioration : Durcissement RLS + operator_id trigger + call_rejections
-- ============================================================================

-- 1. OPERATOR_CALLS — restrict INSERT/UPDATE to operators
DROP POLICY IF EXISTS "Operators can create calls" ON public.operator_calls;
CREATE POLICY "Operators can create calls" ON public.operator_calls
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update calls" ON public.operator_calls;
CREATE POLICY "Operators can update calls" ON public.operator_calls
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 2. CALL_TRANSFERS — restrict INSERT/UPDATE to operators
DROP POLICY IF EXISTS "Operators can create transfers" ON public.call_transfers;
CREATE POLICY "Operators can create transfers" ON public.call_transfers
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update transfers" ON public.call_transfers;
CREATE POLICY "Operators can update transfers" ON public.call_transfers
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 3. BLOCKED_USERS — restrict INSERT/UPDATE to operators
DROP POLICY IF EXISTS "Operators can block users" ON public.blocked_users;
CREATE POLICY "Operators can block users" ON public.blocked_users
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update blocks" ON public.blocked_users;
CREATE POLICY "Operators can update blocks" ON public.blocked_users
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 4. DISPATCHES — restrict INSERT/UPDATE to operators
DROP POLICY IF EXISTS "Operators can create dispatches" ON public.dispatches;
CREATE POLICY "Operators can create dispatches" ON public.dispatches
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update dispatches" ON public.dispatches;
CREATE POLICY "Operators can update dispatches" ON public.dispatches
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 5. CALL_RECORDINGS — restrict INSERT to operators
DROP POLICY IF EXISTS "System can create recordings" ON public.call_recordings;
CREATE POLICY "Operators can create recordings" ON public.call_recordings
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 6. ACTIVE_RESCUERS — restrict to rescuers/volunteers + operators
DROP POLICY IF EXISTS "Authenticated can insert rescuers" ON public.active_rescuers;
CREATE POLICY "Rescuers can insert own position" ON public.active_rescuers
  FOR INSERT TO authenticated
  WITH CHECK (
    get_user_role(auth.uid()) IN ('secouriste', 'volontaire', 'call_center', 'admin')
  );

DROP POLICY IF EXISTS "Authenticated can update rescuers" ON public.active_rescuers;
CREATE POLICY "Rescuers can update own position" ON public.active_rescuers
  FOR UPDATE TO authenticated
  USING (
    (user_id = auth.uid() AND get_user_role(auth.uid()) IN ('secouriste', 'volontaire'))
    OR get_user_role(auth.uid()) IN ('call_center', 'admin')
  );

DROP POLICY IF EXISTS "Authenticated can delete rescuers" ON public.active_rescuers;
CREATE POLICY "Rescuers can delete own position" ON public.active_rescuers
  FOR DELETE TO authenticated
  USING (
    (user_id = auth.uid() AND get_user_role(auth.uid()) IN ('secouriste', 'volontaire'))
    OR get_user_role(auth.uid()) IN ('call_center', 'admin')
  );

-- 7. SIGNALEMENTS — restrict INSERT to operators + citoyens, UPDATE to operators only
DROP POLICY IF EXISTS "Operators can create signalements" ON public.signalements;
CREATE POLICY "Operators and citizens can create signalements" ON public.signalements
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'citoyen'));

DROP POLICY IF EXISTS "Operators can update signalements" ON public.signalements;
CREATE POLICY "Operators can update signalements" ON public.signalements
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 8. MESSAGES — restrict INSERT to operators + secouristes, UPDATE to own messages
DROP POLICY IF EXISTS "Authenticated can create messages" ON public.messages;
CREATE POLICY "Operators can create messages" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste'));

DROP POLICY IF EXISTS "Authenticated can update messages" ON public.messages;
CREATE POLICY "Own messages updatable" ON public.messages
  FOR UPDATE TO authenticated
  USING (sender_id = auth.uid());

-- 9. ADDITIONAL TABLES — harden remaining permissive tables

-- operational_zones: only operators can CUD
DROP POLICY IF EXISTS "Operators can create zones" ON public.operational_zones;
CREATE POLICY "Operators can create zones" ON public.operational_zones
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update zones" ON public.operational_zones;
CREATE POLICY "Operators can update zones" ON public.operational_zones
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can delete zones" ON public.operational_zones;
CREATE POLICY "Operators can delete zones" ON public.operational_zones
  FOR DELETE TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

-- zone_units: only operators can CUD
DROP POLICY IF EXISTS "Operators can assign zone units" ON public.zone_units;
CREATE POLICY "Operators can assign zone units" ON public.zone_units
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update zone units" ON public.zone_units;
CREATE POLICY "Operators can update zone units" ON public.zone_units
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can remove zone units" ON public.zone_units;
CREATE POLICY "Operators can remove zone units" ON public.zone_units
  FOR DELETE TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

-- units: only operators can CUD
DROP POLICY IF EXISTS "Operators can create units" ON public.units;
CREATE POLICY "Operators can create units" ON public.units
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update units" ON public.units;
CREATE POLICY "Operators can update units" ON public.units
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- health_structures: only operators can CUD
DROP POLICY IF EXISTS "Operators can create structures" ON public.health_structures;
CREATE POLICY "Operators can create structures" ON public.health_structures
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update structures" ON public.health_structures;
CREATE POLICY "Operators can update structures" ON public.health_structures
  FOR UPDATE TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
    OR is_linked_structure(id, auth.uid())
  );

DROP POLICY IF EXISTS "Operators can delete structures" ON public.health_structures;
CREATE POLICY "Admins can delete structures" ON public.health_structures
  FOR DELETE TO authenticated
  USING (get_user_role(auth.uid()) = 'admin');

-- sos_questions: only admin/superviseur can CUD
DROP POLICY IF EXISTS "Operators can create SOS questions" ON public.sos_questions;
CREATE POLICY "Admins can create SOS questions" ON public.sos_questions
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update SOS questions" ON public.sos_questions;
CREATE POLICY "Admins can update SOS questions" ON public.sos_questions
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can delete SOS questions" ON public.sos_questions;
CREATE POLICY "Admins can delete SOS questions" ON public.sos_questions
  FOR DELETE TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

-- sos_responses: restrict INSERT/UPDATE to operators
DROP POLICY IF EXISTS "Operators can create sos responses" ON public.sos_responses;
CREATE POLICY "Operators can create sos responses" ON public.sos_responses
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

DROP POLICY IF EXISTS "Operators can update sos responses" ON public.sos_responses;
CREATE POLICY "Operators can update sos responses" ON public.sos_responses
  FOR UPDATE TO authenticated
  USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- signalement_notes: restrict INSERT to operators
DROP POLICY IF EXISTS "Operators can create notes" ON public.signalement_notes;
CREATE POLICY "Operators can create notes" ON public.signalement_notes
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- signalement_media: restrict INSERT to operators
DROP POLICY IF EXISTS "Operators can create media" ON public.signalement_media;
CREATE POLICY "Operators can create media" ON public.signalement_media
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'citoyen'));

-- call_transcriptions: restrict INSERT to operators
DROP POLICY IF EXISTS "Operators can create transcriptions" ON public.call_transcriptions;
CREATE POLICY "Operators can create transcriptions" ON public.call_transcriptions
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- notifications: restrict INSERT to operators
DROP POLICY IF EXISTS "Operators can insert notifications" ON public.notifications;
CREATE POLICY "Operators can insert notifications" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- commune_health_data: restrict ALL to admin only (replace permissive policy)
DROP POLICY IF EXISTS "Operators can manage health data" ON public.commune_health_data;
CREATE POLICY "Admins can manage health data" ON public.commune_health_data
  FOR ALL TO authenticated
  USING (get_user_role(auth.uid()) IN ('admin', 'superviseur'))
  WITH CHECK (get_user_role(auth.uid()) IN ('admin', 'superviseur'));

-- ============================================================================
-- 10. TRIGGER: Validate operator_id = auth.uid() on call claiming
-- ============================================================================

CREATE OR REPLACE FUNCTION public.validate_operator_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Only validate when operator_id changes from NULL to a value
  IF OLD.operator_id IS NULL AND NEW.operator_id IS NOT NULL THEN
    IF NEW.operator_id != auth.uid() THEN
      RAISE EXCEPTION 'operator_id must match authenticated user';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_operator_claim ON public.call_history;
CREATE TRIGGER trg_validate_operator_claim
  BEFORE UPDATE ON public.call_history
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_operator_claim();

-- ============================================================================
-- 11. TABLE: call_rejections (audit trail for dismissed calls)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.call_rejections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL,
  operator_id uuid NOT NULL,
  rejected_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL DEFAULT 'manual'
);

ALTER TABLE public.call_rejections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Operators can insert rejections" ON public.call_rejections
  FOR INSERT TO authenticated
  WITH CHECK (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
    AND operator_id = auth.uid()
  );

CREATE POLICY "Admins can view rejections" ON public.call_rejections
  FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('admin', 'superviseur')
    OR operator_id = auth.uid()
  );
