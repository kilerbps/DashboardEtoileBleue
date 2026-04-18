import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { RtcTokenBuilder, RtcRole } from "npm:agora-token@2.0.3";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const AGORA_APP_ID = "e2e0e5a6ef0d4ce3b2ab9efad48d62cf";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const appCertificate = Deno.env.get("AGORA_APP_CERTIFICATE");

    if (!appCertificate) {
      return new Response(JSON.stringify({ error: "AGORA_APP_CERTIFICATE not configured" }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verify caller identity
    const supabaseAuth = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseAuth.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Verify caller is an operator
    const { data: callerProfile } = await supabase
      .from("users_directory")
      .select("id, first_name, last_name, role")
      .eq("auth_user_id", user.id)
      .single();

    if (!callerProfile || !['call_center', 'admin', 'superviseur'].includes(callerProfile.role)) {
      return new Response(JSON.stringify({ error: "Caller must be an operator" }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const { target_user_id, call_type, incident_id } = body;

    if (!target_user_id) {
      return new Response(JSON.stringify({ error: "target_user_id is required" }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const validCallType = call_type === "video" ? "video" : "audio";

    // Get target rescuer profile
    const { data: targetProfile } = await supabase
      .from("users_directory")
      .select("id, auth_user_id, first_name, last_name, role")
      .eq("auth_user_id", target_user_id)
      .single();

    if (!targetProfile) {
      return new Response(JSON.stringify({ error: "Target user not found" }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Generate channel name
    const channelName = `CENTRALE-${targetProfile.id.substring(0, 8)}-${Date.now()}`;
    const uid = 0;
    const expireTime = 3600;
    const currentTs = Math.floor(Date.now() / 1000);
    const privilegeExpireTs = currentTs + expireTime;

    const token = RtcTokenBuilder.buildTokenWithUid(
      AGORA_APP_ID, appCertificate, channelName, uid,
      RtcRole.PUBLISHER, privilegeExpireTs, privilegeExpireTs
    );

    // INSERT call_history — mobile listens for this via Realtime (citizen_id = target auth_user_id)
    const { data: callRecord, error: insertError } = await supabase
      .from("call_history")
      .insert({
        channel_name: channelName,
        call_type: validCallType === "video" ? "video" : "audio",
        status: "ringing",
        caller_name: `${callerProfile.first_name} ${callerProfile.last_name}`.trim(),
        caller_phone: null,
        citizen_id: targetProfile.auth_user_id,
        incident_id: incident_id || null,
        operator_id: callerProfile.id,
        role: callerProfile.role,
        has_video: validCallType === "video",
        agora_token: token,
        agora_uid: uid,
      })
      .select()
      .single();

    if (insertError) {
      console.error("[call-rescuer] Insert error:", insertError);
      return new Response(JSON.stringify({ error: insertError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`[call-rescuer] Call initiated: ${channelName} (${validCallType}) by operator ${callerProfile.id} to rescuer ${targetProfile.id}`);

    // Fire-and-forget push notification to wake up rescuer app
    try {
      const pushPayload = {
        citizen_id: targetProfile.auth_user_id,
        channel_name: channelName,
        caller_name: `${callerProfile.first_name} ${callerProfile.last_name}`.trim(),
        call_id: callRecord.id,
      };
      fetch(`${supabaseUrl}/functions/v1/send-call-push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify(pushPayload),
      }).catch((e) => console.warn("[call-rescuer] Push failed (non-blocking):", e.message));
    } catch (pushErr) {
      console.warn("[call-rescuer] Push error (non-blocking):", pushErr);
    }

    return new Response(JSON.stringify({
      call_id: callRecord.id,
      channel_name: channelName,
      token,
      app_id: AGORA_APP_ID,
      uid,
      call_type: validCallType,
      target_name: `${targetProfile.first_name} ${targetProfile.last_name}`.trim(),
      expires_at: privilegeExpireTs,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error("[call-rescuer] Error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
