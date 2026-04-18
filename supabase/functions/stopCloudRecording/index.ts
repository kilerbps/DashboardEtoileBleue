/**
 * stopCloudRecording — Mobile-compatible wrapper
 * Stops Agora Cloud Recording and saves the file to Supabase Storage.
 *
 * POST body: { channelId, uid, resourceId, sid }
 * Response:  { success: true, fileUrl: "..." }
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const AGORA_APP_ID = "e2e0e5a6ef0d4ce3b2ab9efad48d62cf";
const AGORA_BASE = "https://api.agora.io/v1/apps";

async function agoraFetch(path: string, method: string, body?: unknown) {
  const customerKey = Deno.env.get("AGORA_CUSTOMER_KEY");
  const customerSecret = Deno.env.get("AGORA_CUSTOMER_SECRET");
  if (!customerKey || !customerSecret) throw new Error("Missing Agora credentials");

  const credentials = btoa(`${customerKey}:${customerSecret}`);
  const url = `${AGORA_BASE}/${AGORA_APP_ID}${path}`;

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json();
  if (!res.ok) throw new Error(`Agora API ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { channelId, uid, resourceId, sid } = await req.json();
    if (!channelId || !resourceId || !sid) {
      return new Response(
        JSON.stringify({ error: "Missing channelId, resourceId, or sid" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Stop the recording
    const stopResult = await agoraFetch(
      `/cloud_recording/resourceid/${resourceId}/sid/${sid}/mode/mix/stop`,
      "POST",
      {
        cname: channelId,
        uid: String(uid || "0"),
        clientRequest: {},
      }
    );

    // Save metadata to Supabase Storage
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const storagePath = `recordings/${channelId}/${sid}.json`;
    const metadata = JSON.stringify({
      channelId,
      sid,
      resourceId,
      stoppedAt: new Date().toISOString(),
      serverResponse: stopResult?.serverResponse || null,
    });

    await supabase.storage
      .from("incidents")
      .upload(storagePath, new Blob([metadata], { type: "application/json" }), {
        contentType: "application/json",
        upsert: true,
      });

    const { data: publicUrlData } = supabase.storage
      .from("incidents")
      .getPublicUrl(storagePath);

    return new Response(
      JSON.stringify({ success: true, fileUrl: publicUrlData.publicUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[stopCloudRecording] Error:", err);
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
