import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = user.id;

    const { data: roleData } = await supabaseAdmin.rpc("get_user_role", { p_auth_user_id: userId });
    if (!["admin", "superviseur"].includes(roleData as string)) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const incidentId = body.incident_id;
    const dryRun = body.dry_run ?? true;

    // Fetch incident(s) - single or batch of critical
    let incidents: any[] = [];

    if (incidentId) {
      const { data } = await supabaseAdmin
        .from("incidents")
        .select("*")
        .eq("id", incidentId)
        .single();
      if (data) incidents = [data];
    } else {
      // Export all unsynced critical incidents from last month
      const lastMonth = new Date();
      lastMonth.setMonth(lastMonth.getMonth() - 1);
      const { data } = await supabaseAdmin
        .from("incidents")
        .select("*")
        .eq("priority", "critical")
        .gte("created_at", lastMonth.toISOString())
        .order("created_at", { ascending: false });
      incidents = data || [];
    }

    if (!incidents.length) {
      return new Response(JSON.stringify({ success: true, message: "Aucun incident critique à exporter", count: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Get org unit mappings
    const { data: orgMappings } = await supabaseAdmin
      .from("dhis2_org_unit_mapping")
      .select("*");

    const orgMap = new Map((orgMappings || []).map((o: any) => [o.pabx_commune, o.dhis2_org_unit_uid]));

    // Build tracked entities
    const trackedEntities = [];

    for (const inc of incidents) {
      // Get SOS responses for gravity
      const { data: sosResp } = await supabaseAdmin
        .from("sos_responses")
        .select("gravity_score, gravity_level")
        .eq("incident_id", inc.id)
        .order("created_at", { ascending: false })
        .limit(1);

      // Get dispatch info
      const { data: dispatch } = await supabaseAdmin
        .from("dispatches")
        .select("dispatched_at, arrived_at, completed_at, status")
        .eq("incident_id", inc.id)
        .order("created_at", { ascending: false })
        .limit(1);

      // Get transfers count
      const { count: transfersCount } = await supabaseAdmin
        .from("call_transfers")
        .select("*", { count: "exact", head: true })
        .eq("incident_id", inc.id);

      // Get recordings count
      const { count: recordingsCount } = await supabaseAdmin
        .from("call_recordings")
        .select("*", { count: "exact", head: true })
        .eq("incident_id", inc.id);

      // Check if citizen is blocked
      const isBlocked = inc.citizen_id
        ? (await supabaseAdmin.rpc("is_citizen_blocked", { p_citizen_id: inc.citizen_id }))?.data?.blocked || false
        : false;

      const orgUnitUid = orgMap.get(inc.commune) || "UNMAPPED";

      trackedEntities.push({
        orgUnit: orgUnitUid,
        trackedEntityType: "PABX_INCIDENT",
        attributes: [
          { attribute: "PABX_REF", value: inc.reference },
          { attribute: "PABX_TYPE", value: inc.type },
          { attribute: "PABX_PRIORITY", value: inc.priority },
          { attribute: "PABX_STATUS", value: inc.status },
          { attribute: "PABX_COMMUNE", value: inc.commune || "" },
          { attribute: "PABX_LAT", value: String(inc.location_lat || "") },
          { attribute: "PABX_LNG", value: String(inc.location_lng || "") },
          { attribute: "PABX_CREATED", value: inc.created_at },
          { attribute: "PABX_CALLER", value: inc.caller_name || "" },
          { attribute: "PABX_PHONE", value: inc.caller_phone || "" },
          { attribute: "PABX_GRAVITY_SCORE", value: String(sosResp?.[0]?.gravity_score || 0) },
          { attribute: "PABX_GRAVITY_LEVEL", value: sosResp?.[0]?.gravity_level || "unknown" },
          { attribute: "PABX_RESPONSE_TIME", value: dispatch?.[0]?.arrived_at && dispatch?.[0]?.dispatched_at
            ? String(Math.round((new Date(dispatch[0].arrived_at).getTime() - new Date(dispatch[0].dispatched_at).getTime()) / 60000))
            : ""
          },
          { attribute: "PABX_DISPATCH_STATUS", value: dispatch?.[0]?.status || "" },
          { attribute: "PABX_TRANSFERS_COUNT", value: String(transfersCount || 0) },
          { attribute: "PABX_RECORDINGS_COUNT", value: String(recordingsCount || 0) },
          { attribute: "PABX_BLOCKED", value: isBlocked ? "true" : "false" },
        ],
      });
    }

    let dhis2Response = null;

    if (!dryRun) {
      const dhis2Url = Deno.env.get("DHIS2_TRACKER_URL") || Deno.env.get("DHIS2_BASE_URL");
      const dhis2Username = Deno.env.get("DHIS2_USERNAME");
      const dhis2Password = Deno.env.get("DHIS2_PASSWORD");

      if (!dhis2Url || !dhis2Username || !dhis2Password) {
        return new Response(JSON.stringify({
          error: "Credentials DHIS2 Tracker non configurés",
        }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      try {
        const response = await fetch(`${dhis2Url}/api/tracker?async=false`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${btoa(`${dhis2Username}:${dhis2Password}`)}`,
          },
          body: JSON.stringify({ trackedEntities }),
        });

        dhis2Response = await response.json();
      } catch (fetchErr: any) {
        dhis2Response = { error: fetchErr.message };
      }
    }

    // Log
    await supabaseAdmin.from("dhis2_export_log").insert({
      period: new Date().toISOString().substring(0, 7).replace("-", ""),
      export_type: "tracker",
      status: dryRun ? "dry_run" : (dhis2Response?.status === "OK" ? "success" : "error"),
      values_sent: trackedEntities.length,
      values_imported: dhis2Response?.stats?.created || 0,
      error_message: dhis2Response?.message || null,
      response_data: dhis2Response,
      exported_by: userId,
      completed_at: new Date().toISOString(),
    });

    return new Response(
      JSON.stringify({
        success: true,
        dry_run: dryRun,
        incidents_processed: trackedEntities.length,
        tracked_entities: trackedEntities,
        dhis2_response: dhis2Response,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
