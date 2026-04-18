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

    // 2. Verify citizen identity
    const supabaseAuth = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await supabaseAuth.auth.getUser();
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const citizenAuthId = userData.user.id;

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // 3. Get citizen profile
    const { data: citizenProfile } = await supabase
      .from("users_directory")
      .select("id, first_name, last_name, role, phone")
      .eq("auth_user_id", citizenAuthId)
      .single();

    if (!citizenProfile) {
      return new Response(JSON.stringify({ error: "Citizen profile not found" }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 4. Parse body
    const body = await req.json();
    const { incident_id, call_type } = body;

    // 5. Find the active dispatch for this citizen
    // If incident_id is provided, use it. Otherwise, find the latest active incident for the citizen.
    let targetIncidentId = incident_id;

    if (!targetIncidentId) {
      // Find the most recent active incident for this citizen
      const { data: activeIncident } = await supabase
        .from("incidents")
        .select("id")
        .eq("citizen_id", citizenAuthId)
        .in("status", ["new", "pending", "in_progress", "dispatched", "en_route", "on_scene"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!activeIncident) {
        return new Response(JSON.stringify({ error: "No active incident found for this citizen" }), {
          status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      targetIncidentId = activeIncident.id;
    } else {
      // Validate the incident belongs to this citizen
      const { data: incident } = await supabase
        .from("incidents")
        .select("id, citizen_id")
        .eq("id", targetIncidentId)
        .single();

      if (!incident || incident.citizen_id !== citizenAuthId) {
        return new Response(JSON.stringify({ error: "Incident not found or does not belong to this citizen" }), {
          status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // 6. Find the active dispatch with the rescuer unit
    const { data: activeDispatch } = await supabase
      .from("dispatches")
      .select("id, unit_id, rescuer_id")
      .eq("incident_id", targetIncidentId)
      .in("status", ACTIVE_DISPATCH_STATUSES)
      .order("dispatched_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!activeDispatch) {
      return new Response(JSON.stringify({ error: "No rescuer team is currently dispatched for your emergency" }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 7. Find the rescuer(s) assigned to this unit
    const { data: rescuers } = await supabase
      .from("users_directory")
      .select("id, auth_user_id, first_name, last_name, role, fcm_token")
      .eq("assigned_unit_id", activeDispatch.unit_id);

    if (!rescuers || rescuers.length === 0) {
      return new Response(JSON.stringify({ error: "No rescuer found for the dispatched unit" }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Use the first rescuer (primary) or the one set as rescuer_id on the dispatch
    const primaryRescuer = activeDispatch.rescuer_id
      ? rescuers.find(r => r.id === activeDispatch.rescuer_id) || rescuers[0]
      : rescuers[0];

    const validCallType = call_type === "video" ? "video" : "audio";

    // 8. Generate Agora channel + token
    const channelName = `CITIZEN-${targetIncidentId.substring(0, 8)}-${Date.now()}`;
    const uid = 0;
    const expireTime = 3600;
    const currentTs = Math.floor(Date.now() / 1000);
    const privilegeExpireTs = currentTs + expireTime;

    const token = RtcTokenBuilder.buildTokenWithUid(
      AGORA_APP_ID, appCertificate, channelName, uid,
      RtcRole.PUBLISHER, privilegeExpireTs, privilegeExpireTs
    );

    // 9. Insert call_history — rescuer's mobile app listens via Realtime
    const { data: callRecord, error: insertError } = await supabase
      .from("call_history")
      .insert({
        channel_name: channelName,
        call_type: validCallType === "video" ? "video" : "audio",
        status: "ringing",
        caller_name: `${citizenProfile.first_name} ${citizenProfile.last_name}`.trim(),
        caller_phone: citizenProfile.phone || null,
        citizen_id: primaryRescuer.auth_user_id, // target = rescuer (they receive the call)
        incident_id: targetIncidentId,
        operator_id: citizenProfile.id,
        role: "citoyen",
        has_video: validCallType === "video",
        agora_token: token,
        agora_uid: uid,
      })
      .select()
      .single();

    if (insertError) {
      console.error("[citizen-call-rescuer] Insert error:", insertError);
      return new Response(JSON.stringify({ error: insertError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`[citizen-call-rescuer] Call initiated: ${channelName} (${validCallType}) by citizen ${citizenProfile.id} to rescuer ${primaryRescuer.id}`);

    // 10. Fire-and-forget push notification to wake up rescuer app
    for (const rescuer of rescuers) {
      try {
        const pushPayload = {
          citizen_id: rescuer.auth_user_id,
          channel_name: channelName,
          caller_name: `${citizenProfile.first_name} ${citizenProfile.last_name}`.trim(),
          call_id: callRecord.id,
        };
        fetch(`${supabaseUrl}/functions/v1/send-call-push`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceRoleKey}`,
          },
          body: JSON.stringify(pushPayload),
        }).catch((e) => console.warn(`[citizen-call-rescuer] Push to ${rescuer.id} failed (non-blocking):`, e.message));
      } catch (pushErr) {
        console.warn(`[citizen-call-rescuer] Push error for ${rescuer.id} (non-blocking):`, pushErr);
      }
    }

    return new Response(JSON.stringify({
      call_id: callRecord.id,
      channel_name: channelName,
      token,
      app_id: AGORA_APP_ID,
      uid,
      call_type: validCallType,
      rescuer_name: `${primaryRescuer.first_name} ${primaryRescuer.last_name}`.trim(),
      incident_id: targetIncidentId,
      dispatch_id: activeDispatch.id,
      expires_at: privilegeExpireTs,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error("[citizen-call-rescuer] Error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
