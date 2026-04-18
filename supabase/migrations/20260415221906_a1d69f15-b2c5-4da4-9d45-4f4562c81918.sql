
CREATE OR REPLACE FUNCTION public.notify_dispatch_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  target_user_id UUID;
  incident_title TEXT;
  _supabase_url text;
  _anon_key text;
BEGIN
  -- In-app notification (existing logic)
  SELECT ud.auth_user_id INTO target_user_id
  FROM public.users_directory ud
  WHERE ud.assigned_unit_id = NEW.unit_id
  LIMIT 1;

  SELECT title INTO incident_title
  FROM public.incidents
  WHERE id = NEW.incident_id;

  IF target_user_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, type, reference_id)
    VALUES (
      target_user_id,
      '🚨 Nouvelle mission assignée',
      COALESCE(incident_title, 'Intervention urgente') || ' — Consultez les détails.',
      'dispatch',
      NEW.id
    );
  END IF;

  -- Push notification via edge function (works even when app is closed)
  SELECT current_setting('app.settings.supabase_url', true) INTO _supabase_url;
  SELECT current_setting('app.settings.supabase_anon_key', true) INTO _anon_key;

  IF _supabase_url IS NOT NULL AND _anon_key IS NOT NULL THEN
    PERFORM net.http_post(
      url := rtrim(_supabase_url, '/') || '/functions/v1/send-dispatch-unit-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || _anon_key
      ),
      body := jsonb_build_object(
        'record', jsonb_build_object(
          'id', NEW.id,
          'incident_id', NEW.incident_id,
          'unit_id', NEW.unit_id,
          'rescuer_id', NEW.rescuer_id,
          'status', NEW.status
        )
      )
    );
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'notify_dispatch_created failed: %', SQLERRM;
  RETURN NEW;
END;
$function$;
