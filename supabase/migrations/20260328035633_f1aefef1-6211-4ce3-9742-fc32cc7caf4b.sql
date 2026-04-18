
DO $$
DECLARE
  tbl text;
  tbls text[] := ARRAY['incidents','units','profiles','dispatches','agents','call_transfers','call_transcriptions','signalements'];
BEGIN
  FOREACH tbl IN ARRAY tbls
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION WHEN duplicate_object THEN
      -- Already in publication, skip
    END;
  END LOOP;
END;
$$;
