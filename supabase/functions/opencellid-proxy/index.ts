import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const OPENCELLID_API_KEY = Deno.env.get("OPENCELLID_API_KEY") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const FETCH_TIMEOUT_MS = 10_000;
const DAILY_QUOTA_LIMIT = 4500; // Stop before hitting 5000
const MAX_TILE_DEG = 0.04; // ~4.5km tiles (was 0.018)

function isValidCoord(lat: number, lng: number): boolean {
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
  });
}

interface TileBBox {
  latmin: number; latmax: number; lonmin: number; lonmax: number;
}

function splitBBox(latmin: number, latmax: number, lonmin: number, lonmax: number): TileBBox[] {
  const tiles: TileBBox[] = [];
  for (let lat = latmin; lat < latmax; lat += MAX_TILE_DEG) {
    for (let lon = lonmin; lon < lonmax; lon += MAX_TILE_DEG) {
      tiles.push({
        latmin: lat,
        latmax: Math.min(lat + MAX_TILE_DEG, latmax),
        lonmin: lon,
        lonmax: Math.min(lon + MAX_TILE_DEG, lonmax),
      });
    }
  }
  return tiles;
}

async function fetchTile(tile: TileBBox, mcc: string, limit: number): Promise<any[]> {
  const url = `https://opencellid.org/cell/getInArea?key=${OPENCELLID_API_KEY}&BBOX=${tile.latmin},${tile.lonmin},${tile.latmax},${tile.lonmax}&mcc=${mcc}&format=json&limit=${limit}`;
  
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "PABX-Radar/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    
    if (res.status === 429) throw new Error("RATE_LIMITED");
    if (!res.ok) return [];
    
    const data = await res.json();
    
    if (data.error || data.code || data.message) {
      const errMsg = data.error || data.message || "";
      if (errMsg.includes("Daily limit") || errMsg.includes("exceeded")) {
        throw new Error("QUOTA_EXHAUSTED");
      }
      console.error("[opencellid] API error in 200:", data);
      return [];
    }
    
    return data.cells || [];
  } catch (err: any) {
    clearTimeout(timeout);
    if (err.message === "RATE_LIMITED" || err.message === "QUOTA_EXHAUSTED") throw err;
    if (err.name === "AbortError") {
      console.error("[opencellid] Tile fetch timeout");
      return [];
    }
    console.error("[opencellid] Tile fetch error:", err.message);
    return [];
  }
}

function getSupabaseAdmin() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
}

async function getCachedTowers(supabase: any, latmin: number, latmax: number, lonmin: number, lonmax: number, mcc: string, limit: number) {
  const { data, error } = await supabase
    .from("cell_towers_cache")
    .select("*")
    .gte("lat", latmin)
    .lte("lat", latmax)
    .gte("lng", lonmin)
    .lte("lng", lonmax)
    .eq("mcc", parseInt(mcc))
    .limit(limit);
  
  if (error) {
    console.error("[opencellid] Cache read error:", error.message);
    return [];
  }
  return data || [];
}

async function upsertTowers(supabase: any, cells: any[]) {
  if (!cells.length) return;
  
  const rows = cells.map((c: any) => ({
    mcc: c.mcc,
    mnc: c.mnc,
    lac: c.lac,
    cellid: c.cellid,
    lat: c.lat,
    lng: c.lon,
    radio: c.radio || "GSM",
    range: c.range || 1000,
    samples: c.samples || 0,
    average_signal_strength: c.averageSignalStrength || 0,
    fetched_at: new Date().toISOString(),
  }));
  
  // Batch upsert in chunks of 500
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500);
    const { error } = await supabase
      .from("cell_towers_cache")
      .upsert(batch, { onConflict: "mcc,mnc,lac,cellid", ignoreDuplicates: false });
    if (error) console.error("[opencellid] Cache upsert error:", error.message);
  }
}

async function checkAndIncrementQuota(supabase: any, tileCount: number): Promise<{ allowed: boolean; remaining: number }> {
  const today = new Date().toISOString().slice(0, 10);
  
  // Get or create today's counter
  const { data: existing } = await supabase
    .from("opencellid_quota")
    .select("request_count")
    .eq("request_date", today)
    .maybeSingle();
  
  const currentCount = existing?.request_count || 0;
  
  if (currentCount + tileCount > DAILY_QUOTA_LIMIT) {
    return { allowed: false, remaining: Math.max(0, DAILY_QUOTA_LIMIT - currentCount) };
  }
  
  // Increment
  await supabase
    .from("opencellid_quota")
    .upsert(
      { request_date: today, request_count: currentCount + tileCount, updated_at: new Date().toISOString() },
      { onConflict: "request_date" }
    );
  
  return { allowed: true, remaining: DAILY_QUOTA_LIMIT - currentCount - tileCount };
}

function cacheToCells(cached: any[]) {
  return cached.map((c: any) => ({
    lat: c.lat,
    lon: c.lng,
    mcc: c.mcc,
    mnc: c.mnc,
    lac: c.lac,
    cellid: c.cellid,
    radio: c.radio,
    range: c.range,
    samples: c.samples,
    averageSignalStrength: c.average_signal_strength,
  }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const latmin = parseFloat(url.searchParams.get("latmin") || "0");
    const latmax = parseFloat(url.searchParams.get("latmax") || "0");
    const lonmin = parseFloat(url.searchParams.get("lonmin") || "0");
    const lonmax = parseFloat(url.searchParams.get("lonmax") || "0");
    const mcc = url.searchParams.get("mcc") || "630";
    const limit = Math.min(parseInt(url.searchParams.get("limit") || "2000", 10), 10000);

    if (latmin === 0 && latmax === 0 && lonmin === 0 && lonmax === 0) {
      return jsonResponse({ cells: [], meta: { error: "Paramètres BBOX requis (latmin, latmax, lonmin, lonmax)." } }, 200);
    }
    if (!isValidCoord(latmin, lonmin) || !isValidCoord(latmax, lonmax)) {
      return jsonResponse({ cells: [], meta: { error: "Coordonnées BBOX invalides." } }, 200);
    }
    if (latmin >= latmax || lonmin >= lonmax) {
      return jsonResponse({ cells: [], meta: { error: "BBOX invalide : latmin < latmax et lonmin < lonmax requis." } }, 200);
    }

    const latSpan = latmax - latmin;
    const lonSpan = lonmax - lonmin;
    const approxTiles = Math.ceil(latSpan / MAX_TILE_DEG) * Math.ceil(lonSpan / MAX_TILE_DEG);
    if (approxTiles > 200) {
      return jsonResponse({
        cells: [],
        meta: { error: "Zone trop large. Zoomez pour afficher les antennes.", tooLarge: true },
      }, 200);
    }

    const supabase = getSupabaseAdmin();

    // Phase 1: Check DB cache
    const cached = await getCachedTowers(supabase, latmin, latmax, lonmin, lonmax, mcc, limit);
    
    // If cache has enough data, return it directly
    if (cached.length >= 10) {
      return jsonResponse({
        cells: cacheToCells(cached).slice(0, limit),
        meta: {
          totalCells: cached.length,
          fromCache: true,
          truncated: cached.length > limit,
        },
      }, 200, { "Cache-Control": "public, max-age=3600" });
    }

    // Phase 2: Try OpenCellID API
    if (!OPENCELLID_API_KEY) {
      // No API key — return whatever cache we have
      return jsonResponse({
        cells: cacheToCells(cached).slice(0, limit),
        meta: { fromCache: true, error: cached.length === 0 ? "Clé API OpenCellID non configurée." : undefined },
      }, 200);
    }

    const tiles = splitBBox(latmin, latmax, lonmin, lonmax);
    
    // Check quota before calling API
    const quota = await checkAndIncrementQuota(supabase, tiles.length);
    if (!quota.allowed) {
      console.log(`[opencellid] Quota protection: ${quota.remaining} remaining, need ${tiles.length}`);
      return jsonResponse({
        cells: cacheToCells(cached).slice(0, limit),
        meta: {
          totalCells: cached.length,
          fromCache: true,
          quotaExhausted: true,
          quotaRemaining: quota.remaining,
          error: cached.length === 0
            ? "Quota API OpenCellID épuisé. Les antennes seront disponibles demain."
            : undefined,
        },
      }, 200, { "Cache-Control": "public, max-age=3600" });
    }

    // Fetch from OpenCellID
    const allCells: any[] = [];
    const seen = new Set<string>();
    let quotaExhausted = false;

    const batchSize = 6;
    for (let i = 0; i < tiles.length; i += batchSize) {
      const batch = tiles.slice(i, i + batchSize);
      const results = await Promise.allSettled(
        batch.map(t => fetchTile(t, mcc, Math.min(limit, 1000)))
      );
      
      for (const r of results) {
        if (r.status === "rejected") {
          if (r.reason?.message === "QUOTA_EXHAUSTED" || r.reason?.message === "RATE_LIMITED") {
            quotaExhausted = true;
          }
          continue;
        }
        for (const cell of r.value) {
          const key = `${cell.mcc}-${cell.mnc}-${cell.lac}-${cell.cellid}`;
          if (!seen.has(key)) {
            seen.add(key);
            allCells.push(cell);
          }
        }
      }
      
      if (quotaExhausted) break;
    }

    // Save fetched cells to cache (async, don't block response)
    if (allCells.length > 0) {
      upsertTowers(supabase, allCells).catch(e => console.error("[opencellid] Background upsert failed:", e));
    }

    // Merge cached + fresh data
    const mergedCells = [...cacheToCells(cached)];
    for (const cell of allCells) {
      const key = `${cell.mcc}-${cell.mnc}-${cell.lac}-${cell.cellid}`;
      if (!seen.has(`cached-${key}`)) {
        mergedCells.push(cell);
      }
    }

    return jsonResponse({
      cells: mergedCells.slice(0, limit),
      meta: {
        tilesFetched: tiles.length,
        totalCells: mergedCells.length,
        freshCells: allCells.length,
        cachedCells: cached.length,
        truncated: mergedCells.length > limit,
        quotaExhausted,
        fromCache: allCells.length === 0 && cached.length > 0,
        ...(quotaExhausted ? { error: "Quota OpenCellID atteint. Données partielles depuis le cache." } : {}),
      },
    }, 200, {
      "Cache-Control": "public, max-age=86400",
    });
  } catch (error: any) {
    return jsonResponse({ cells: [], meta: { error: error.message || "Erreur interne du proxy" } }, 200);
  }
});
