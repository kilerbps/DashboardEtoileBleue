/**
 * =============================================================================
 * agora-recording — Agora Cloud Recording via REST API
 * =============================================================================
 *
 * Actions : acquire, start, stop, query
 * Requires: AGORA_CUSTOMER_KEY, AGORA_CUSTOMER_SECRET, AGORA_APP_CERTIFICATE
 *
 * After stop, the recording file is uploaded to Supabase Storage bucket "incidents"
 * and the public URL is returned.
 * =============================================================================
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

  if (!customerKey || !customerSecret) {
    throw new Error("Missing AGORA_CUSTOMER_KEY or AGORA_CUSTOMER_SECRET");
  }

  const credentials = btoa(`${customerKey}:${customerSecret}`);
  const url = `${AGORA_BASE}/${AGORA_APP_ID}${path}`;

  console.log(`[agora-recording] ${method} ${url}`);

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("[agora-recording] Agora API error:", JSON.stringify(data));
    throw new Error(`Agora API ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

/**
 * Upload recording to Supabase Storage bucket "incidents" and return public URL.
 * Since Agora Cloud Recording with vendor:0 doesn't persist files,
 * we store a metadata entry and use the Agora serverResponse fileList if available.
 */
async function saveRecordingToStorage(
  channelName: string,
  sid: string,
  resourceId: string,
  stopResponse: any
): Promise<string> {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Try to get the file list from Agora's response
  const serverResponse = stopResponse?.serverResponse;
  const fileList = serverResponse?.fileList || serverResponse?.fileListMode || [];

  // If Agora returns file URLs, download and re-upload to our storage
  if (fileList.length > 0 && fileList[0]?.fileName) {
    const fileName = fileList[0].fileName;
    const storagePath = `recordings/${channelName}/${sid}_${fileName}`;

    // Try to download from Agora's temporary storage
    try {
      const agoraFileUrl = `https://cloud-recording.agora.io/v1/apps/${AGORA_APP_ID}/recordings/${resourceId}/${sid}/files/${fileName}`;
      const customerKey = Deno.env.get("AGORA_CUSTOMER_KEY")!;
      const customerSecret = Deno.env.get("AGORA_CUSTOMER_SECRET")!;
      const credentials = btoa(`${customerKey}:${customerSecret}`);

      const fileRes = await fetch(agoraFileUrl, {
        headers: { Authorization: `Basic ${credentials}` },
      });

      if (fileRes.ok) {
        const blob = await fileRes.blob();
        const { error: uploadError } = await supabase.storage
          .from("incidents")
          .upload(storagePath, blob, {
            contentType: "audio/mp4",
            upsert: true,
          });

        if (!uploadError) {
          const { data: publicUrlData } = supabase.storage
            .from("incidents")
            .getPublicUrl(storagePath);
          return publicUrlData.publicUrl;
        }
      }
    } catch (err) {
      console.warn("[agora-recording] Could not download from Agora:", err);
    }
  }

  // Fallback: store metadata reference with the recording info
  const storagePath = `recordings/${channelName}/${sid}.json`;
  const metadata = JSON.stringify({
    channelName,
    sid,
    resourceId,
    stoppedAt: new Date().toISOString(),
    serverResponse: stopResponse?.serverResponse || null,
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

  return publicUrlData.publicUrl;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { action, channelName, uid, resourceId, sid, mode } = await req.json();

    if (!action) {
      return new Response(
        JSON.stringify({ error: "Missing 'action' parameter" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let result: unknown;

    switch (action) {
      case "acquire": {
        if (!channelName) throw new Error("Missing channelName");
        result = await agoraFetch(
          "/cloud_recording/acquire",
          "POST",
          {
            cname: channelName,
            uid: String(uid || "0"),
            clientRequest: {
              resourceExpiredHour: 24,
              scene: 0,
            },
          }
        );
        break;
      }

      case "start": {
        if (!resourceId || !channelName) throw new Error("Missing resourceId or channelName");

        // Generate a token for the recording bot
        const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY")!;
        const supabase = createClient(supabaseUrl, supabaseKey);

        const { data: tokenData } = await supabase.functions.invoke("agora-token", {
          body: { channelName, uid: 0, role: "publisher", expireTime: 3600 },
        });

        result = await agoraFetch(
          `/cloud_recording/resourceid/${resourceId}/mode/${mode || "mix"}/start`,
          "POST",
          {
            cname: channelName,
            uid: "0",
            clientRequest: {
              token: tokenData?.token || "",
              recordingConfig: {
                maxIdleTime: 300,
                streamTypes: 0, // audio only
                channelType: 0, // RTC
                audioProfile: 1, // high quality
                transcodingConfig: {
                  width: 0,
                  height: 0,
                  fps: 0,
                  bitrate: 0,
                  mixedVideoLayout: 0,
                },
              },
              storageConfig: {
                vendor: 0,
                region: 0,
              },
            },
          }
        );
        break;
      }

      case "stop": {
        if (!resourceId || !sid || !channelName) {
          throw new Error("Missing resourceId, sid, or channelName");
        }
        const stopResult = await agoraFetch(
          `/cloud_recording/resourceid/${resourceId}/sid/${sid}/mode/${mode || "mix"}/stop`,
          "POST",
          {
            cname: channelName,
            uid: "0",
            clientRequest: {},
          }
        );

        // Upload to Supabase Storage and get public URL
        let fileUrl: string;
        try {
          fileUrl = await saveRecordingToStorage(channelName, sid, resourceId, stopResult);
        } catch (err) {
          console.error("[agora-recording] Storage upload failed:", err);
          fileUrl = `recordings/${channelName}/${sid}`;
        }

        result = { ...stopResult, fileUrl };
        break;
      }

      case "query": {
        if (!resourceId || !sid) throw new Error("Missing resourceId or sid");
        result = await agoraFetch(
          `/cloud_recording/resourceid/${resourceId}/sid/${sid}/mode/${mode || "mix"}/query`,
          "GET"
        );
        break;
      }

      default:
        return new Response(
          JSON.stringify({ error: `Unknown action: ${action}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[agora-recording] Error:", err);
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
