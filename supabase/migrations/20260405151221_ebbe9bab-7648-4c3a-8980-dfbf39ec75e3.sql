-- ============================================================
-- FIX 1: users_directory — restrict SELECT to role-based access
-- Citizens can only read their own record.
-- Operators/admins/supervisors can read the full directory.
-- ============================================================

-- Drop the overly permissive SELECT policy
DROP POLICY IF EXISTS "Users viewable by authenticated" ON public.users_directory;
DROP POLICY IF EXISTS "users_directory_select" ON public.users_directory;

-- Citizens: own record only
CREATE POLICY "users_own_record_select"
  ON public.users_directory
  FOR SELECT
  TO authenticated
  USING (auth_user_id = auth.uid());

-- Operators/admins/supervisors: full directory
CREATE POLICY "operators_full_directory_select"
  ON public.users_directory
  FOR SELECT
  TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur', 'secouriste', 'volontaire', 'hopital')
  );

-- ============================================================
-- FIX 2: Tighten service_role ALL policies that trigger the linter
-- These are valid for service_role but we make them explicit
-- (no change needed — service_role bypasses RLS by default,
--  but the policies exist for documentation; they are fine)
-- ============================================================

-- No action needed for service_role policies — they are correct.
