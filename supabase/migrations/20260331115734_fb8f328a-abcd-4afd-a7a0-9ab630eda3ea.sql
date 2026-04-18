
-- Performance indexes for call_history
CREATE INDEX IF NOT EXISTS idx_call_history_citizen ON public.call_history(citizen_id);
CREATE INDEX IF NOT EXISTS idx_call_history_channel ON public.call_history(channel_name);
CREATE INDEX IF NOT EXISTS idx_call_history_incident ON public.call_history(incident_id);

-- Performance indexes for messages
CREATE INDEX IF NOT EXISTS idx_messages_sender ON public.messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_recipient ON public.messages(recipient_id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON public.messages(created_at);

-- Performance indexes for notifications
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON public.notifications(created_at DESC);

-- Performance indexes for incidents
CREATE INDEX IF NOT EXISTS idx_incidents_citizen ON public.incidents(citizen_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON public.incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_created ON public.incidents(created_at DESC);

-- Ensure notifications is in realtime publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
