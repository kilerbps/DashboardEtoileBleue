CREATE OR REPLACE FUNCTION public.validate_operator_claim()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Only validate when operator_id changes from NULL to a value
  IF OLD.operator_id IS NULL AND NEW.operator_id IS NOT NULL THEN
    -- Accept if operator_id matches auth.uid() directly
    IF NEW.operator_id = auth.uid() THEN
      RETURN NEW;
    END IF;
    -- Accept if operator_id is a users_directory.id belonging to auth.uid()
    IF EXISTS (
      SELECT 1 FROM public.users_directory
      WHERE id = NEW.operator_id AND auth_user_id = auth.uid()
    ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'operator_id must match authenticated user';
  END IF;
  RETURN NEW;
END;
$function$;