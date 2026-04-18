
-- 1a. New columns on incidents
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS device_model TEXT;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS battery_level TEXT;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS network_state TEXT;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS recommended_actions TEXT;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS recommended_facility TEXT;

-- 1b. Extend incident_status enum
ALTER TYPE incident_status ADD VALUE IF NOT EXISTS 'pending';
ALTER TYPE incident_status ADD VALUE IF NOT EXISTS 'en_route';
ALTER TYPE incident_status ADD VALUE IF NOT EXISTS 'arrived';
ALTER TYPE incident_status ADD VALUE IF NOT EXISTS 'investigating';
ALTER TYPE incident_status ADD VALUE IF NOT EXISTS 'ended';

-- 1c. Create notifications table
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info',
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- RLS policies for notifications
CREATE POLICY "Citizens can view own notifications"
  ON notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Citizens can update own notifications"
  ON notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Operators can insert notifications"
  ON notifications FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY "Operators can view all notifications"
  ON notifications FOR SELECT
  TO authenticated
  USING (true);

-- 1d. Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
