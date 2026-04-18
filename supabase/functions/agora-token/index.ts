import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { RtcTokenBuilder, RtcRole } from "npm:agora-token@2.0.3";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const appId = "e2e0e5a6ef0d4ce3b2ab9efad48d62cf";
    const appCertificate = Deno.env.get("AGORA_APP_CERTIFICATE");

    if (!appCertificate) {
      return new Response(
        JSON.stringify({ error: "AGORA_APP_CERTIFICATE not configured" }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json();
    const channelName = body?.channelName;
    const uid = body?.uid ?? 0;
    const role = body?.role ?? "publisher";
    const expireTime = body?.expireTime ?? 3600;

    if (!channelName || typeof channelName !== "string") {
      return new Response(
        JSON.stringify({ error: "channelName is required and must be a string" }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const agoraRole = role === "subscriber" ? RtcRole.SUBSCRIBER : RtcRole.PUBLISHER;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpireTs = currentTimestamp + expireTime;

    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      channelName,
      uid,
      agoraRole,
      privilegeExpireTs,
      privilegeExpireTs
    );

    console.log(`[agora-token] Generated token for channel: ${channelName}, uid: ${uid}`);

    return new Response(
      JSON.stringify({ token, appId, channelName, uid, expiresAt: privilegeExpireTs }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error("[agora-token] Error:", error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
