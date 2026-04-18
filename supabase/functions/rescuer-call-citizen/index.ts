import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { RtcTokenBuilder, RtcRole } from "npm:agora-token@2.0.3";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const AGORA_APP_ID = "e2e0e5a6ef0d4ce3b2ab9efad48d62cf";

const ACTIVE_DISPATCH_STATUSES = [
  'dispatched', 'en_route', 'on_scene', 'en_route_hospital', 'arrived_hospital'
];

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // 1. Auth check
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

    // 2. Verify caller identity via getUser (standard method)
    const supabaseAuth = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await supabaseAuth.auth.getUser();
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const callerAuthId = userData.user.id;

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // 3. Parse body
    const body = await req.json();
    const { incident_id, citizen_id, call_type } = body;

    if (!incident_id || !citizen_id) {
      return new Response(JSON.stringify({ error: "incident_id and citizen_id are required" }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const validCallType = call_type === "video" ? "video" : "audio";

    // 4. Get rescuer profile
    const { data: rescuerProfile } = await supabase
      .from("users_directory")
      .select("id, first_name, last_name, role, assigned_unit_id")
      .eq("auth_user_id", callerAuthId)
      .single();

    if (!rescuerProfile) {
      return new Response(JSON.stringify({ error: "Rescuer profile not found" }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 5. Validate rescuer has an active dispatch for this incident
    if (!rescuerProfile.assigned_unit_id) {
      return new Response(JSON.stringify({ error: "Rescuer has no assigned unit" }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: activeDispatch } = await supabase
      .from("dispatches")
      .select("id")
      .eq("incident_id", incident_id)
      .eq("unit_id", rescuerProfile.assigned_unit_id)
      .in("status", ACTIVE_DISPATCH_STATUSES)
      .maybeSingle();

    if (!activeDispatch) {
      return new Response(JSON.stringify({ error: "No active dispatch for this incident" }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 6. Validate citizen_id matches the incident
    const { data: incident } = await supabase
      .from("incidents")
      .select("citizen_id")
      .eq("id", incident_id)
      .single();

    if (!incident || incident.citizen_id !== citizen_id) {
      return new Response(JSON.stringify({ error: "citizen_id does not match incident" }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 7. Generate Agora channel + token
    const channelName = `RESCUER-${incident_id.substring(0, 8)}-${Date.now()}`;
    const uid = 0;
    const expireTime = 3600;
    const currentTs = Math.floor(Date.now() / 1000);
    const privilegeExpireTs = currentTs + expireTime;

    const token = RtcTokenBuilder.buildTokenWithUid(
      AGORA_APP_ID, appCertificate, channelName, uid,
      RtcRole.PUBLISHER, privilegeExpireTs, privilegeExpireTs
    );

    // 8. Insert call_history — citizen's mobile app listens via Realtime
    const { data: callRecord, error: insertError } = await supabase
      .from("call_history")
      .insert({
        channel_name: channelName,
        call_type: validCallType === "video" ? "video" : "audio",
        status: "ringing",
        caller_name: `${rescuerProfile.first_name} ${rescuerProfile.last_name}`.trim(),
        caller_phone: null,
        citizen_id: citizen_id,
        incident_id: incident_id,
        operator_id: rescuerProfile.id,
        role: rescuerProfile.role,
        has_video: validCallType === "video",
        agora_token: token,
        agora_uid: uid,
      })
      .select()
      .single();

    if (insertError) {
      console.error("[rescuer-call-citizen] Insert error:", insertError);
      return new Response(JSON.stringify({ error: insertError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`[rescuer-call-citizen] Call initiated: ${channelName} (${validCallType}) by ${rescuerProfile.id} to citizen ${citizen_id}`);

    // 9. Fire-and-forget push notification to wake up citizen app
    try {
      const pushPayload = {
        citizen_id,
        channel_name: channelName,
        caller_name: `${rescuerProfile.first_name} ${rescuerProfile.last_name}`.trim(),
        call_id: callRecord.id,
      };
      fetch(`${supabaseUrl}/functions/v1/send-call-push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify(pushPayload),
      }).catch((e) => console.warn("[rescuer-call-citizen] Push failed (non-blocking):", e.message));
    } catch (pushErr) {
      console.warn("[rescuer-call-citizen] Push error (non-blocking):", pushErr);
    }

    return new Response(JSON.stringify({
      call_id: callRecord.id,
      channel_name: channelName,
      token,
      app_id: AGORA_APP_ID,
      uid,
      call_type: validCallType,
      expires_at: privilegeExpireTs,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error("[rescuer-call-citizen] Error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
