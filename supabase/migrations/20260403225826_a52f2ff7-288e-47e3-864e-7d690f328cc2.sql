
-- Revoke public/anon access to materialized views so they're not exposed via Data API
REVOKE ALL ON public.mv_incidents_by_commune FROM anon, authenticated;
REVOKE ALL ON public.mv_daily_kpis FROM anon, authenticated;
REVOKE ALL ON public.mv_signalements_by_commune FROM anon, authenticated;
REVOKE ALL ON public.mv_calls_by_commune FROM anon, authenticated;

-- Only service_role (used by Edge Functions) can access
GRANT SELECT ON public.mv_incidents_by_commune TO service_role;
GRANT SELECT ON public.mv_daily_kpis TO service_role;
GRANT SELECT ON public.mv_signalements_by_commune TO service_role;
GRANT SELECT ON public.mv_calls_by_commune TO service_role;
