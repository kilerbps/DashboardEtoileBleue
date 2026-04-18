-- ============================================================
-- COMPREHENSIVE SECURITY FIX — April 2026
-- Fixes all 18 security findings from scan
-- ============================================================

-- =====================
-- 1. users_directory: DROP the remaining blanket SELECT
-- =====================
DROP POLICY IF EXISTS "Users directory viewable by authenticated" ON public.users_directory;

-- =====================
-- 2. call_history: Restrict SELECT to operators + own records for citizens
-- =====================
DROP POLICY IF EXISTS "Call history viewable by authenticated" ON public.call_history;

CREATE POLICY "call_history_select_operators"
  ON public.call_history FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste', 'volontaire', 'hopital')
  );

CREATE POLICY "call_history_select_own"
  ON public.call_history FOR SELECT TO authenticated
  USING (citizen_id = auth.uid());

-- =====================
-- 3. incidents: Restrict SELECT to operators + own records
-- =====================
DROP POLICY IF EXISTS "Incidents viewable by authenticated" ON public.incidents;

CREATE POLICY "incidents_select_operators"
  ON public.incidents FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste', 'volontaire', 'hopital')
  );

CREATE POLICY "incidents_select_own"
  ON public.incidents FOR SELECT TO authenticated
  USING (citizen_id = auth.uid());

-- =====================
-- 4. blocked_users: Restrict SELECT to operators only
-- =====================
DROP POLICY IF EXISTS "Blocked users viewable by authenticated" ON public.blocked_users;

CREATE POLICY "blocked_users_select_operators"
  ON public.blocked_users FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- =====================
-- 5. call_queue: Restrict SELECT to operators only
-- =====================
DROP POLICY IF EXISTS "Queue viewable by authenticated" ON public.call_queue;

CREATE POLICY "call_queue_select_operators"
  ON public.call_queue FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- =====================
-- 6. sos_responses: Restrict SELECT to operators + own records
-- =====================
DROP POLICY IF EXISTS "SOS responses viewable by authenticated" ON public.sos_responses;

CREATE POLICY "sos_responses_select_operators"
  ON public.sos_responses FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste', 'volontaire')
  );

CREATE POLICY "sos_responses_select_own"
  ON public.sos_responses FOR SELECT TO authenticated
  USING (citizen_id = auth.uid());

-- =====================
-- 7. call_transcriptions: Restrict SELECT to operators only
-- =====================
DROP POLICY IF EXISTS "Transcriptions viewable by authenticated" ON public.call_transcriptions;

CREATE POLICY "call_transcriptions_select_operators"
  ON public.call_transcriptions FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- =====================
-- 8. call_recordings: Restrict SELECT to operators only
-- =====================
DROP POLICY IF EXISTS "Recordings viewable by authenticated" ON public.call_recordings;

CREATE POLICY "call_recordings_select_operators"
  ON public.call_recordings FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- =====================
-- 9. call_transfers: Restrict SELECT to operators only
-- =====================
DROP POLICY IF EXISTS "Transfers viewable by authenticated" ON public.call_transfers;

CREATE POLICY "call_transfers_select_operators"
  ON public.call_transfers FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- =====================
-- 10. operator_calls: Restrict SELECT to operators only
-- =====================
DROP POLICY IF EXISTS "Operator calls viewable by authenticated" ON public.operator_calls;

CREATE POLICY "operator_calls_select_operators"
  ON public.operator_calls FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur')
  );

-- =====================
-- 11. messages: Restrict SELECT to participants or operators
-- =====================
DROP POLICY IF EXISTS "Messages viewable by authenticated" ON public.messages;

CREATE POLICY "messages_select_operators"
  ON public.messages FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste')
  );

CREATE POLICY "messages_select_own"
  ON public.messages FOR SELECT TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid()::text);

-- =====================
-- 12. active_rescuers: Restrict SELECT to operators + rescuers
-- =====================
DROP POLICY IF EXISTS "Rescuers viewable by authenticated" ON public.active_rescuers;

CREATE POLICY "active_rescuers_select_operators"
  ON public.active_rescuers FOR SELECT TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste', 'volontaire')
  );

-- =====================
-- 13. sos_questions_audit: Restrict INSERT to admins/service_role
-- =====================
DROP POLICY IF EXISTS "System can insert audit" ON public.sos_questions_audit;

CREATE POLICY "audit_insert_admins_only"
  ON public.sos_questions_audit FOR INSERT TO authenticated
  WITH CHECK (
    get_user_role(auth.uid()) IN ('admin', 'superviseur')
  );

-- Keep service_role access for trigger
CREATE POLICY "audit_insert_service_role"
  ON public.sos_questions_audit FOR INSERT TO service_role
  WITH CHECK (true);

-- =====================
-- 14. Storage: Make incidents bucket private
-- =====================
UPDATE storage.buckets SET public = false WHERE id = 'incidents';

-- Drop public SELECT on incidents storage
DROP POLICY IF EXISTS "Public can view incident files" ON storage.objects;
DROP POLICY IF EXISTS "Incident files are publicly accessible" ON storage.objects;

-- Add authenticated SELECT for incidents bucket
CREATE POLICY "incidents_storage_select_authenticated"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'incidents');

-- =====================
-- 15. Storage: Fix avatars UPDATE with ownership check
-- =====================
DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can update avatars" ON storage.objects;

CREATE POLICY "avatars_update_own"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1])
  WITH CHECK (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1]);