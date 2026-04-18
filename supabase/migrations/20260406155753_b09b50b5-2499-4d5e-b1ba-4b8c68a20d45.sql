
-- 1. CRITICAL: Prevent privilege escalation via trigger on users_directory
-- Block non-admins from modifying sensitive columns (role, pin_code, agent_login_id, must_change_password, matricule)
CREATE OR REPLACE FUNCTION public.protect_sensitive_user_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- If the caller is NOT an admin/superviseur, block changes to sensitive fields
  IF get_user_role(auth.uid()) NOT IN ('admin', 'superviseur') THEN
    -- Prevent role changes
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Only admins can modify the role field';
    END IF;
    -- Prevent pin_code changes
    IF NEW.pin_code IS DISTINCT FROM OLD.pin_code THEN
      RAISE EXCEPTION 'Only admins can modify the pin_code field';
    END IF;
    -- Prevent agent_login_id changes
    IF NEW.agent_login_id IS DISTINCT FROM OLD.agent_login_id THEN
      RAISE EXCEPTION 'Only admins can modify the agent_login_id field';
    END IF;
    -- Prevent must_change_password changes
    IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password THEN
      RAISE EXCEPTION 'Only admins can modify the must_change_password field';
    END IF;
    -- Prevent matricule changes
    IF NEW.matricule IS DISTINCT FROM OLD.matricule THEN
      RAISE EXCEPTION 'Only admins can modify the matricule field';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_sensitive_user_fields
BEFORE UPDATE ON public.users_directory
FOR EACH ROW
EXECUTE FUNCTION public.protect_sensitive_user_fields();

-- 2. Fix notifications: restrict "Operators can view all notifications" to actual operators
DROP POLICY IF EXISTS "Operators can view all notifications" ON public.notifications;
CREATE POLICY "Operators can view all notifications" ON public.notifications
FOR SELECT TO authenticated
USING (get_user_role(auth.uid()) IN ('call_center', 'admin', 'superviseur'));

-- 3. Fix incidents storage: remove public SELECT policy
DROP POLICY IF EXISTS "Public can view incident media" ON storage.objects;
