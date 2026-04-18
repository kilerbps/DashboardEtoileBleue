-- La table notifications existe déjà, on ajoute les colonnes manquantes et le trigger

-- Ajouter colonne body si manquante
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS body TEXT;
-- Ajouter colonne reference_id si manquante  
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS reference_id UUID;

-- Index
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications(user_id, is_read) WHERE is_read = false;

-- Realtime
ALTER TABLE public.notifications REPLICA IDENTITY FULL;

-- Trigger pour notifier l'urgentiste quand un dispatch est créé
CREATE OR REPLACE FUNCTION public.notify_dispatch_created()
RETURNS TRIGGER AS $$
DECLARE
  target_user_id UUID;
  incident_title TEXT;
BEGIN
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public';

CREATE TRIGGER trg_notify_on_dispatch
AFTER INSERT ON public.dispatches
FOR EACH ROW
EXECUTE FUNCTION public.notify_dispatch_created();