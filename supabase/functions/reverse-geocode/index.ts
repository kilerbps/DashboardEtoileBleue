import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

async function fetchWithRetry(url: string, options: RequestInit, retries = 3): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    const res = await fetch(url, options);
    if (res.ok) return res;
    if (res.status === 429 && i < retries - 1) {
      const wait = Math.pow(2, i + 1) * 1000; // 2s, 4s, 8s
      console.log(`Nominatim 429, retry ${i + 1} in ${wait}ms`);
      await new Promise(r => setTimeout(r, wait));
      continue;
    }
    return res; // non-retryable error
  }
  throw new Error("Max retries reached");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { incident_id, lat, lng } = await req.json();

    if (!incident_id || lat == null || lng == null) {
      return new Response(
        JSON.stringify({ error: "incident_id, lat, lng requis" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Try Nominatim with retry
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1&accept-language=fr`;

    let fullAddress = `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;

    try {
      const geoRes = await fetchWithRetry(nominatimUrl, {
        headers: { "User-Agent": "EtoileBleue-PABX/1.0" },
      });

      if (geoRes.ok) {
        const geoData = await geoRes.json();
        const addr = geoData.address || {};

        const parts: string[] = [];
        const road = addr.road || addr.pedestrian || addr.footway || addr.path;
        if (road) parts.push(road);
        if (addr.house_number) parts.unshift(`N°${addr.house_number}`);
        const area = addr.suburb || addr.neighbourhood || addr.quarter || addr.village;
        if (area && area !== road) parts.push(area);
        const district = addr.city_district || addr.borough;
        if (district && district !== area) parts.push(district);
        const city = addr.city || addr.town || addr.municipality || "Kinshasa";
        if (city && city !== district) parts.push(city);

        fullAddress = parts.length > 0
          ? parts.join(", ")
          : geoData.display_name || fullAddress;
      } else {
        console.warn(`Nominatim failed with ${geoRes.status}, using coordinate fallback`);
      }
    } catch (geoErr) {
      console.warn("Nominatim fetch failed, using coordinate fallback:", geoErr.message);
    }

    // Update incident regardless
    const { error: updateError } = await supabase
      .from("incidents")
      .update({ location_address: fullAddress })
      .eq("id", incident_id);

    if (updateError) {
      console.error("Update error:", updateError);
      return new Response(
        JSON.stringify({ error: "DB update failed", details: updateError.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: true, address: fullAddress }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("reverse-geocode error:", err);
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
