
-- ============================================
-- Strategy 3: Materialized Views for heavy aggregations
-- ============================================

-- MV: Incidents aggregated by commune
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_incidents_by_commune AS
SELECT
  commune,
  status::text as status,
  priority::text as priority,
  type,
  COUNT(*) as total,
  MIN(created_at) as first_at,
  MAX(created_at) as last_at
FROM public.incidents
WHERE commune IS NOT NULL
GROUP BY commune, status, priority, type;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_incidents_commune ON public.mv_incidents_by_commune (commune, status, priority, type);

-- MV: Daily KPIs
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_daily_kpis AS
SELECT
  date_trunc('day', created_at)::date as day,
  COUNT(*) as total_incidents,
  COUNT(*) FILTER (WHERE priority::text = 'critical') as critical_count,
  COUNT(*) FILTER (WHERE priority::text = 'high') as high_count,
  COUNT(*) FILTER (WHERE status::text IN ('resolved', 'archived')) as resolved_count,
  AVG(EXTRACT(EPOCH FROM (resolved_at - created_at))) FILTER (WHERE resolved_at IS NOT NULL) as avg_resolution_seconds
FROM public.incidents
GROUP BY date_trunc('day', created_at)::date;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_daily_kpis ON public.mv_daily_kpis (day);

-- MV: Signalements aggregated by commune and category
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_signalements_by_commune AS
SELECT
  commune,
  category,
  status,
  priority,
  COUNT(*) as total,
  MIN(created_at) as first_at,
  MAX(created_at) as last_at
FROM public.signalements
WHERE commune IS NOT NULL
GROUP BY commune, category, status, priority;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_signalements_commune ON public.mv_signalements_by_commune (commune, category, status, priority);

-- MV: Call stats by commune and type
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_calls_by_commune AS
SELECT
  commune,
  call_type::text as call_type,
  status::text as status,
  COUNT(*) as total,
  AVG(duration_seconds) FILTER (WHERE duration_seconds IS NOT NULL) as avg_duration_seconds
FROM public.call_history
WHERE commune IS NOT NULL
GROUP BY commune, call_type, status;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_calls_commune ON public.mv_calls_by_commune (commune, call_type, status);

-- Function to refresh all materialized views
CREATE OR REPLACE FUNCTION public.refresh_api_materialized_views()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_incidents_by_commune;
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_daily_kpis;
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_signalements_by_commune;
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_calls_by_commune;
END;
$$;

-- Strategy 2: Multi-layer rate limiting - add hourly/daily columns to rate_limits
ALTER TABLE public.rate_limits ADD COLUMN IF NOT EXISTS window_type text NOT NULL DEFAULT 'minute';

-- Index for fast rate limit lookups
CREATE INDEX IF NOT EXISTS idx_rate_limits_key_type ON public.rate_limits (key, window_type, window_start);

-- Add hourly/daily limit columns to api_keys
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS rate_limit_per_hour integer NOT NULL DEFAULT 1000;
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS rate_limit_per_day integer NOT NULL DEFAULT 10000;
