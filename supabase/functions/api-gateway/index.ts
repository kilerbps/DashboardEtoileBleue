import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

// ===== Strategy 1: Intelligent In-Memory Cache =====
interface CacheEntry {
  data: any;
  timestamp: number;
  etag: string;
}

const cache = new Map<string, CacheEntry>();
let cacheHits = 0;
let cacheMisses = 0;

// TTL per category (in milliseconds)
const CATEGORY_TTL: Record<string, number> = {
  health_structures: 5 * 60 * 1000,    // 5 min — static
  personnel: 5 * 60 * 1000,            // 5 min — aggregated
  signalements: 2 * 60 * 1000,         // 2 min
  calls: 30 * 1000,                     // 30s — active
  incidents: 30 * 1000,                 // 30s — active
  dispatches: 30 * 1000,               // 30s — active
  call_recordings: 5 * 60 * 1000,      // 5 min — archival
  call_transcriptions: 2 * 60 * 1000,  // 2 min
  call_transfers: 60 * 1000,           // 1 min — semi-active
  blocked_users: 5 * 60 * 1000,        // 5 min
  sos_responses: 2 * 60 * 1000,        // 2 min
  call_rejections: 5 * 60 * 1000,      // 5 min — archival
  catalog: 10 * 60 * 1000,             // 10 min — rarely changes
  stats: 2 * 60 * 1000,                // 2 min
  mv_stats: 5 * 60 * 1000,             // 5 min — materialized views
};

const DEFAULT_TTL = 60 * 1000; // 1 min default
const MAX_CACHE_SIZE = 500;

function getCacheTTL(category: string, subAction?: string): number {
  if (subAction === "stats") return CATEGORY_TTL.stats;
  return CATEGORY_TTL[category] || DEFAULT_TTL;
}

function getCacheKey(path: string, params: string): string {
  return `${path}?${params}`;
}

function generateEtag(data: any): string {
  const str = JSON.stringify(data);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return `"${Math.abs(hash).toString(36)}"`;
}

function getFromCache(key: string, ttl: number): CacheEntry | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > ttl) {
    cache.delete(key);
    return null;
  }
  return entry;
}

function setCache(key: string, data: any): CacheEntry {
  // Evict oldest entries if cache is too large
  if (cache.size >= MAX_CACHE_SIZE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  const entry: CacheEntry = { data, timestamp: Date.now(), etag: generateEtag(data) };
  cache.set(key, entry);
  return entry;
}

// Columns to NEVER expose (PII / security)
const REDACTED_COLUMNS = new Set([
  "caller_name", "caller_phone", "citizen_id", "auth_user_id", "email",
  "phone", "pin_code", "fcm_token", "agent_login_id", "id_number",
  "agora_token", "key_hash", "first_name", "last_name",
  "emergency_contact_name", "emergency_contact_phone",
]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const url = new URL(req.url);
  const pathParts = url.pathname.replace(/^\/api-gateway\/?/, "").split("/").filter(Boolean);

  // GET /health — includes cache stats
  if (pathParts[0] === "health") {
    return jsonResponse({
      status: "ok",
      timestamp: new Date().toISOString(),
      version: "2.0.0",
      cache: { size: cache.size, hits: cacheHits, misses: cacheMisses, hit_rate: cacheHits + cacheMisses > 0 ? `${Math.round(cacheHits / (cacheHits + cacheMisses) * 100)}%` : "N/A" },
    });
  }

  // Authenticate via X-API-Key
  const apiKey = req.headers.get("x-api-key");
  if (!apiKey) return jsonResponse({ error: "Missing X-API-Key header" }, 401);

  const keyHash = await sha256(apiKey);

  const { data: keyRow, error: keyError } = await supabaseAdmin
    .from("api_keys")
    .select("id, partner_id, is_active, expires_at, rate_limit_per_minute, rate_limit_per_hour, rate_limit_per_day, environment")
    .eq("key_hash", keyHash)
    .maybeSingle();

  if (keyError || !keyRow) return jsonResponse({ error: "Invalid API key" }, 401);
  if (!keyRow.is_active) return jsonResponse({ error: "API key is deactivated" }, 403);
  if (keyRow.expires_at && new Date(keyRow.expires_at) < new Date()) return jsonResponse({ error: "API key has expired" }, 403);

  // ===== Strategy 2: Multi-Layer Rate Limiting =====
  const rateLimitResult = await checkMultiLayerRateLimit(supabaseAdmin, keyRow.id, {
    minute: keyRow.rate_limit_per_minute,
    hour: keyRow.rate_limit_per_hour || 1000,
    day: keyRow.rate_limit_per_day || 10000,
  });

  if (!rateLimitResult.ok) {
    const retryAfter = rateLimitResult.retryAfter || 60;
    return jsonResponse(
      { error: "Rate limit exceeded", limit: rateLimitResult.limitHit, window: rateLimitResult.window, retry_after: retryAfter },
      429,
      {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(rateLimitResult.limitHit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": new Date(Date.now() + retryAfter * 1000).toISOString(),
      },
    );
  }

  // Backpressure: if usage > 80%, add progressive delay
  if (rateLimitResult.usagePercent > 80) {
    const delayMs = Math.min(2000, Math.round((rateLimitResult.usagePercent - 80) * 100));
    await new Promise(r => setTimeout(r, delayMs));
  }

  // Load scopes
  const { data: scopes } = await supabaseAdmin
    .from("api_key_scopes")
    .select("scope, filters")
    .eq("api_key_id", keyRow.id);

  const scopeSet = new Set((scopes || []).map((s: any) => s.scope));
  const scopeFilters = Object.fromEntries((scopes || []).map((s: any) => [s.scope, s.filters || {}]));

  const startTime = Date.now();
  let response: Response;

  // Check ETag / If-None-Match for cache
  const ifNoneMatch = req.headers.get("if-none-match");

  try {
    if (pathParts[0] === "catalog") {
      response = await handleCatalog(supabaseAdmin, scopeSet, url, ifNoneMatch);
    } else if (pathParts[0] === "data" && pathParts[1]) {
      const category = pathParts[1];
      const subAction = pathParts[2];
      const scopeKey = `${category}:read`;

      if (!scopeSet.has(scopeKey)) {
        response = jsonResponse({ error: `Access denied: scope '${scopeKey}' not granted` }, 403);
      } else {
        response = await handleData(supabaseAdmin, category, subAction, url, scopeFilters[scopeKey] || {}, ifNoneMatch);
      }
    } else {
      response = jsonResponse({
        error: "Not found",
        available_endpoints: ["/health", "/catalog", "/data/{category}", "/data/{category}/stats"],
      }, 404);
    }
  } catch (err: any) {
    response = jsonResponse({ error: "Internal error", message: err.message }, 500);
  }

  // Add rate limit headers to all responses
  const rateLimitHeaders: Record<string, string> = {
    "X-RateLimit-Limit-Minute": String(keyRow.rate_limit_per_minute),
    "X-RateLimit-Remaining-Minute": String(rateLimitResult.remainingMinute),
    "X-RateLimit-Limit-Hour": String(keyRow.rate_limit_per_hour || 1000),
    "X-RateLimit-Remaining-Hour": String(rateLimitResult.remainingHour),
  };
  for (const [k, v] of Object.entries(rateLimitHeaders)) {
    response.headers.set(k, v);
  }

  // Log access (non-blocking)
  logAccess(supabaseAdmin, keyRow, pathParts, response, startTime, req);

  return response;
});

// ===== Cache-Aware Handlers =====

async function handleCatalog(supabase: any, scopeSet: Set<string>, url: URL, ifNoneMatch: string | null) {
  const cacheKey = getCacheKey("catalog", "");
  const ttl = CATEGORY_TTL.catalog;
  const cached = getFromCache(cacheKey, ttl);

  if (cached) {
    cacheHits++;
    if (ifNoneMatch === cached.etag) return notModifiedResponse(cached.etag);
    return cachedJsonResponse(cached, ttl);
  }
  cacheMisses++;

  const { data } = await supabase
    .from("api_data_catalog")
    .select("category_code, category_label, description, available_fields, is_active, display_order")
    .eq("is_active", true)
    .order("display_order");

  const filtered = (data || [])
    .filter((c: any) => scopeSet.has(`${c.category_code}:read`))
    .map((c: any) => ({
      code: c.category_code,
      label: c.category_label,
      description: c.description,
      fields: JSON.parse(typeof c.available_fields === "string" ? c.available_fields : JSON.stringify(c.available_fields)),
    }));

  const body = { data: filtered, total: filtered.length };
  const entry = setCache(cacheKey, body);
  return cachedJsonResponse(entry, ttl);
}

async function handleData(supabase: any, category: string, subAction: string | undefined, url: URL, scopeFilters: any, ifNoneMatch: string | null) {
  const cacheKey = getCacheKey(`data/${category}/${subAction || "list"}`, url.searchParams.toString());
  const ttl = getCacheTTL(category, subAction);
  const cached = getFromCache(cacheKey, ttl);

  if (cached) {
    cacheHits++;
    if (ifNoneMatch === cached.etag) return notModifiedResponse(cached.etag);
    return cachedJsonResponse(cached, ttl);
  }
  cacheMisses++;

  // Resolve catalog entry
  const { data: catalog } = await supabase
    .from("api_data_catalog")
    .select("*")
    .eq("category_code", category)
    .eq("is_active", true)
    .maybeSingle();

  if (!catalog) return jsonResponse({ error: `Category '${category}' not found or inactive` }, 404);

  const sourceTable = catalog.source_table;
  const allowedFields: string[] = JSON.parse(
    typeof catalog.available_fields === "string" ? catalog.available_fields : JSON.stringify(catalog.available_fields)
  );
  const safeFields = allowedFields.filter((f: string) => !REDACTED_COLUMNS.has(f));

  if (subAction === "stats") {
    return handleStats(supabase, sourceTable, category, url, scopeFilters, cacheKey, ttl);
  }

  // Personnel is always aggregated
  if (category === "personnel") {
    return handlePersonnelStats(supabase, cacheKey, ttl);
  }

  // Pagination
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1"));
  const limit = Math.min(1000, Math.max(1, parseInt(url.searchParams.get("limit") || "100")));
  const offset = (page - 1) * limit;

  let query = supabase.from(sourceTable).select(safeFields.join(","), { count: "exact" });

  // Apply scope filters
  if (scopeFilters.communes && Array.isArray(scopeFilters.communes)) {
    query = query.in("commune", scopeFilters.communes);
  }

  // Apply URL filters
  const filters: Record<string, string | null> = {
    commune: url.searchParams.get("commune"),
    status: url.searchParams.get("status"),
    type: url.searchParams.get("type"),
    priority: url.searchParams.get("priority"),
  };
  for (const [field, value] of Object.entries(filters)) {
    if (value) query = query.eq(field, value);
  }
  const from = url.searchParams.get("from");
  if (from) query = query.gte("created_at", from);
  const to = url.searchParams.get("to");
  if (to) query = query.lte("created_at", to);

  query = query.range(offset, offset + limit - 1).order("created_at", { ascending: false });

  const { data, count, error } = await query;
  if (error) return jsonResponse({ error: "Query failed", details: error.message }, 500);

  const body = {
    data: data || [],
    pagination: { page, limit, total: count || 0, pages: Math.ceil((count || 0) / limit) },
  };
  const entry = setCache(cacheKey, body);
  return cachedJsonResponse(entry, ttl);
}

async function handleStats(supabase: any, sourceTable: string, category: string, url: URL, scopeFilters: any, cacheKey: string, ttl: number) {
  const commune = url.searchParams.get("commune");
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const groupBy = url.searchParams.get("group_by");

  // Try materialized views first for common queries without date filters
  if (!from && !to && !commune) {
    const mvName = getMaterializedView(category);
    if (mvName) {
      const { data: mvData } = await supabase.from(mvName).select("*");
      if (mvData && mvData.length > 0) {
        const aggregated = aggregateMVData(mvData, groupBy);
        const body = { data: aggregated, source: "materialized_view" };
        const entry = setCache(cacheKey, body);
        return cachedJsonResponse(entry, CATEGORY_TTL.mv_stats);
      }
    }
  }

  // Fallback to live query
  let countQuery = supabase.from(sourceTable).select("*", { count: "exact", head: true });
  if (commune) countQuery = countQuery.eq("commune", commune);
  if (from) countQuery = countQuery.gte("created_at", from);
  if (to) countQuery = countQuery.lte("created_at", to);
  if (scopeFilters.communes && Array.isArray(scopeFilters.communes)) {
    countQuery = countQuery.in("commune", scopeFilters.communes);
  }
  const { count } = await countQuery;

  let breakdown: Record<string, number> | null = null;
  if (groupBy) {
    const validGroupFields = ["commune", "type", "priority", "status", "category", "call_type", "severity"];
    if (groupBy === "month") {
      let dataQuery = supabase.from(sourceTable).select("created_at");
      if (commune) dataQuery = dataQuery.eq("commune", commune);
      if (from) dataQuery = dataQuery.gte("created_at", from);
      if (to) dataQuery = dataQuery.lte("created_at", to);
      if (scopeFilters.communes) dataQuery = dataQuery.in("commune", scopeFilters.communes);
      const { data: rows } = await dataQuery.limit(10000);
      breakdown = {};
      for (const r of rows || []) {
        const month = r.created_at?.substring(0, 7) || "unknown";
        breakdown[month] = (breakdown[month] || 0) + 1;
      }
    } else if (validGroupFields.includes(groupBy)) {
      let dataQuery = supabase.from(sourceTable).select(groupBy);
      if (commune) dataQuery = dataQuery.eq("commune", commune);
      if (from) dataQuery = dataQuery.gte("created_at", from);
      if (to) dataQuery = dataQuery.lte("created_at", to);
      if (scopeFilters.communes) dataQuery = dataQuery.in("commune", scopeFilters.communes);
      const { data: rows } = await dataQuery.limit(10000);
      breakdown = {};
      for (const r of rows || []) {
        const key = String(r[groupBy] || "unknown");
        breakdown[key] = (breakdown[key] || 0) + 1;
      }
    }
  }

  const body = {
    data: {
      total_records: count || 0,
      period: { from: from || "all", to: to || "now" },
      commune: commune || "all",
      ...(breakdown ? { breakdown, group_by: groupBy } : {}),
    },
    source: "live_query",
  };
  const entry = setCache(cacheKey, body);
  return cachedJsonResponse(entry, ttl);
}

async function handlePersonnelStats(supabase: any, cacheKey: string, ttl: number) {
  const { data } = await supabase
    .from("users_directory")
    .select("role, zone, available, status, specialization, grade");

  const byRole: Record<string, number> = {};
  const byZone: Record<string, number> = {};
  let availableCount = 0;

  for (const u of data || []) {
    byRole[u.role] = (byRole[u.role] || 0) + 1;
    if (u.zone) byZone[u.zone] = (byZone[u.zone] || 0) + 1;
    if (u.available) availableCount++;
  }

  const body = { data: { total: (data || []).length, available: availableCount, by_role: byRole, by_zone: byZone } };
  const entry = setCache(cacheKey, body);
  return cachedJsonResponse(entry, ttl);
}

// ===== Materialized View Helpers =====

function getMaterializedView(category: string): string | null {
  const map: Record<string, string> = {
    incidents: "mv_incidents_by_commune",
    signalements: "mv_signalements_by_commune",
    calls: "mv_calls_by_commune",
  };
  return map[category] || null;
}

function aggregateMVData(rows: any[], groupBy: string | null): any {
  const total = rows.reduce((s: number, r: any) => s + (r.total || 0), 0);

  if (!groupBy) return { total_records: total };

  const breakdown: Record<string, number> = {};
  for (const r of rows) {
    const key = String(r[groupBy] || "unknown");
    breakdown[key] = (breakdown[key] || 0) + (r.total || 0);
  }
  return { total_records: total, breakdown, group_by: groupBy };
}

// ===== Strategy 2: Multi-Layer Rate Limiting =====

interface RateLimitConfig { minute: number; hour: number; day: number; }
interface RateLimitResult {
  ok: boolean;
  usagePercent: number;
  remainingMinute: number;
  remainingHour: number;
  window?: string;
  limitHit?: number;
  retryAfter?: number;
}

async function checkMultiLayerRateLimit(supabase: any, keyId: string, limits: RateLimitConfig): Promise<RateLimitResult> {
  const now = Date.now();
  const baseKey = `api:${keyId}`;

  // Check all 3 windows in parallel
  const [minuteResult, hourResult, dayResult] = await Promise.all([
    checkWindow(supabase, `${baseKey}:min`, 60_000, limits.minute, "minute"),
    checkWindow(supabase, `${baseKey}:hr`, 3_600_000, limits.hour, "hour"),
    checkWindow(supabase, `${baseKey}:day`, 86_400_000, limits.day, "day"),
  ]);

  // Return failure for the first exceeded window
  for (const result of [minuteResult, hourResult, dayResult]) {
    if (!result.ok) {
      return {
        ok: false,
        usagePercent: 100,
        remainingMinute: minuteResult.remaining,
        remainingHour: hourResult.remaining,
        window: result.window,
        limitHit: result.limit,
        retryAfter: result.retryAfter,
      };
    }
  }

  // Calculate highest usage percent across all windows
  const usagePercent = Math.max(
    (1 - minuteResult.remaining / limits.minute) * 100,
    (1 - hourResult.remaining / limits.hour) * 100,
    (1 - dayResult.remaining / limits.day) * 100,
  );

  return { ok: true, usagePercent, remainingMinute: minuteResult.remaining, remainingHour: hourResult.remaining };
}

async function checkWindow(supabase: any, key: string, windowMs: number, limit: number, windowType: string) {
  const windowStart = new Date(Date.now() - windowMs).toISOString();

  const { data } = await supabase
    .from("rate_limits")
    .select("id, count")
    .eq("key", key)
    .eq("window_type", windowType)
    .gte("window_start", windowStart)
    .maybeSingle();

  if (!data) {
    await supabase.from("rate_limits").insert({
      key,
      count: 1,
      window_type: windowType,
      window_start: new Date().toISOString(),
      expires_at: new Date(Date.now() + windowMs).toISOString(),
    });
    return { ok: true, remaining: limit - 1, window: windowType, limit, retryAfter: 0 };
  }

  if (data.count >= limit) {
    const retryAfter = windowType === "minute" ? 60 : windowType === "hour" ? 3600 : 86400;
    return { ok: false, remaining: 0, window: windowType, limit, retryAfter };
  }

  await supabase.from("rate_limits").update({ count: data.count + 1 }).eq("id", data.id);
  return { ok: true, remaining: limit - data.count - 1, window: windowType, limit, retryAfter: 0 };
}

// ===== Response Helpers =====

function jsonResponse(body: any, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
  });
}

function cachedJsonResponse(entry: CacheEntry, ttlMs: number): Response {
  return new Response(JSON.stringify(entry.data), {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "ETag": entry.etag,
      "Cache-Control": `public, max-age=${Math.round(ttlMs / 1000)}`,
      "X-Cache": Date.now() - entry.timestamp < 100 ? "MISS" : "HIT",
      "X-Cache-TTL": `${Math.round(ttlMs / 1000)}s`,
    },
  });
}

function notModifiedResponse(etag: string): Response {
  return new Response(null, {
    status: 304,
    headers: { ...corsHeaders, "ETag": etag },
  });
}

// ===== Utilities =====

async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function logAccess(supabase: any, keyRow: any, pathParts: string[], response: Response, startTime: number, req: Request) {
  try {
    const responseClone = response.clone();
    const statusCode = responseClone.status;
    let recordsReturned = 0;
    try {
      const body = await responseClone.json();
      recordsReturned = Array.isArray(body.data) ? body.data.length : (body.data?.total_records || body.total || 0);
    } catch {}

    await supabase.from("api_access_logs").insert({
      api_key_id: keyRow.id,
      partner_id: keyRow.partner_id,
      endpoint: `/${pathParts.join("/")}`,
      method: "GET",
      status_code: statusCode,
      response_time_ms: Date.now() - startTime,
      records_returned: recordsReturned,
      ip_address: req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || "unknown",
      user_agent: req.headers.get("user-agent") || "unknown",
    });

    await supabase.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", keyRow.id);
  } catch {}
}
