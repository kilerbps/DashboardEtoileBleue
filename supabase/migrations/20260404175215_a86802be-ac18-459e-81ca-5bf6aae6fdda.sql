
-- Index partiels pour signalements actifs
CREATE INDEX IF NOT EXISTS idx_signalements_active
  ON signalements (created_at DESC)
  WHERE status IN ('nouveau', 'en_cours', 'enquete');

CREATE INDEX IF NOT EXISTS idx_signalements_priority_critical
  ON signalements (created_at DESC)
  WHERE priority = 'critique' AND status NOT IN ('resolu', 'classe', 'transfere');

-- Realtime sur signalement_notes
ALTER PUBLICATION supabase_realtime ADD TABLE signalement_notes;

-- RLS citoyen : ne voit que ses signalements
DROP POLICY IF EXISTS "Signalements viewable by authenticated" ON signalements;
CREATE POLICY "Signalements viewable by authenticated" ON signalements
  FOR SELECT TO authenticated USING (
    CASE
      WHEN get_user_role(auth.uid()) IN ('call_center','admin','superviseur','hopital','secouriste')
      THEN true
      ELSE citizen_phone = (
        SELECT phone FROM users_directory WHERE auth_user_id = auth.uid() LIMIT 1
      )
    END
  );
