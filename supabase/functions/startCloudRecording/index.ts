/**
 * startCloudRecording — Mobile-compatible wrapper
 * Acquires a resource and starts Agora Cloud Recording in one call.
 *
 * POST body: { channelId, uid, token }
 * Response:  { resourceId, sid }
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
    const { channelId, uid, token } = await req.json();
    if (!channelId) {
      return new Response(JSON.stringify({ error: "Missing channelId" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const recordingUid = String(uid || "0");

    // Step 1: Acquire
    const acquireResult = await agoraFetch("/cloud_recording/acquire", "POST", {
      cname: channelId,
      uid: recordingUid,
      clientRequest: { resourceExpiredHour: 24, scene: 0 },
    });

    const resourceId = acquireResult.resourceId;
    if (!resourceId) throw new Error("No resourceId from acquire");

    // Generate token if not provided
    let recordingToken = token;
    if (!recordingToken) {
      const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
      const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!
      );
      const { data: tokenData } = await supabase.functions.invoke("agora-token", {
        body: { channelName: channelId, uid: parseInt(recordingUid) || 0, role: "publisher", expireTime: 3600 },
      });
      recordingToken = tokenData?.token || "";
    }

    // Step 2: Start
    const startResult = await agoraFetch(
      `/cloud_recording/resourceid/${resourceId}/mode/mix/start`,
      "POST",
      {
        cname: channelId,
        uid: recordingUid,
        clientRequest: {
          token: recordingToken,
          recordingConfig: {
            maxIdleTime: 300,
            streamTypes: 0,
            channelType: 0,
            audioProfile: 1,
            transcodingConfig: { width: 0, height: 0, fps: 0, bitrate: 0, mixedVideoLayout: 0 },
          },
          storageConfig: { vendor: 0, region: 0 },
        },
      }
    );

    return new Response(
      JSON.stringify({ resourceId, sid: startResult.sid }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[startCloudRecording] Error:", err);
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
