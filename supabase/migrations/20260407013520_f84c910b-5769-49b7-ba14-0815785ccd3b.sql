CREATE OR REPLACE FUNCTION public.on_call_history_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Ne réagir que quand le statut passe à completed ou missed
  IF NEW.status IN ('completed', 'missed') AND OLD.status IN ('ringing', 'active') THEN

    -- 1. Marquer l'entrée call_queue correspondante
    UPDATE public.call_queue
    SET 
      status = CASE WHEN NEW.status = 'completed' THEN 'completed' ELSE 'abandoned' END,
      completed_at = CASE WHEN NEW.status = 'completed' THEN now() ELSE NULL END,
      abandoned_at = CASE WHEN NEW.status = 'missed' THEN now() ELSE NULL END
    WHERE channel_name = NEW.channel_name
      AND status IN ('waiting', 'assigned', 'answered');

    -- 2. Marquer l'incident comme ended SEULEMENT si encore en statut new
    --    Ne PAS toucher les incidents déjà in_progress (déjà pris en charge)
    UPDATE public.incidents
    SET 
      status = 'ended',
      ended_by = COALESCE(NEW.ended_by, 'system'),
      updated_at = now()
    WHERE reference = NEW.channel_name
      AND status = 'new';

    -- 3. Redistribuer les appels en attente UNIQUEMENT pour les appels missed
    --    Pour les appels completed, la redistribution est inutile
    IF NEW.status = 'missed' THEN
      PERFORM public.auto_assign_queue();
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;