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
    // Auth check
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

    // Check role
    const { data: roleData } = await supabaseAdmin.rpc("get_user_role", { p_auth_user_id: userId });
    if (!["admin", "superviseur"].includes(roleData as string)) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const period = body.period || getLastMonthPeriod();
    const dryRun = body.dry_run ?? true;

    const { startDate, endDate } = periodToDates(period);

    // Get org unit mappings
    const { data: orgMappings } = await supabaseAdmin
      .from("dhis2_org_unit_mapping")
      .select("*");

    // Get active data element mappings
    const { data: deMappings } = await supabaseAdmin
      .from("dhis2_data_element_mapping")
      .select("*")
      .eq("is_active", true);

    if (!orgMappings?.length) {
      return new Response(JSON.stringify({
        error: "Aucun mapping d'unités organisationnelles configuré. Configurez les mappings DHIS2 d'abord.",
      }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Aggregate data per commune
    const allDataValueSets: any[] = [];

    for (const org of orgMappings) {
      const dataValues = await aggregateForOrgUnit(
        supabaseAdmin,
        org,
        deMappings || [],
        startDate,
        endDate,
        period
      );

      if (dataValues.length > 0) {
        allDataValueSets.push({
          orgUnit: org.dhis2_org_unit_uid,
          orgUnitName: org.dhis2_org_unit_name || org.pabx_commune,
          period,
          dataValues,
        });
      }
    }

    // Log the export
    const logEntry = {
      period,
      export_type: "aggregate",
      status: dryRun ? "dry_run" : "pending",
      values_sent: allDataValueSets.reduce((sum, s) => sum + s.dataValues.length, 0),
      exported_by: userId,
    };

    let dhis2Response = null;

    if (!dryRun) {
      const dhis2Url = Deno.env.get("DHIS2_BASE_URL");
      const dhis2Username = Deno.env.get("DHIS2_USERNAME");
      const dhis2Password = Deno.env.get("DHIS2_PASSWORD");

      if (!dhis2Url || !dhis2Username || !dhis2Password) {
        logEntry.status = "error";
        logEntry.error_message = "Credentials DHIS2 non configurés (DHIS2_BASE_URL, DHIS2_USERNAME, DHIS2_PASSWORD)";
      } else {
        // Build DHIS2 payload
        const dhis2Payload = {
          dataValues: allDataValueSets.flatMap((set) =>
            set.dataValues.map((dv: any) => ({
              dataElement: dv.dataElement,
              period: set.period,
              orgUnit: set.orgUnit,
              categoryOptionCombo: dv.categoryOptionCombo || undefined,
              value: String(dv.value),
            }))
          ),
        };

        try {
          const response = await fetch(
            `${dhis2Url}/api/dataValueSets?importStrategy=CREATE_AND_UPDATE`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Basic ${btoa(`${dhis2Username}:${dhis2Password}`)}`,
              },
              body: JSON.stringify(dhis2Payload),
            }
          );

          dhis2Response = await response.json();

          if (response.ok && dhis2Response.status === "SUCCESS") {
            logEntry.status = "success";
            logEntry.values_imported = dhis2Response.importCount?.imported || 0;
            logEntry.values_updated = dhis2Response.importCount?.updated || 0;
            logEntry.values_ignored = dhis2Response.importCount?.ignored || 0;
          } else {
            logEntry.status = "error";
            logEntry.error_message = dhis2Response.message || `HTTP ${response.status}`;
          }
        } catch (fetchErr: any) {
          logEntry.status = "error";
          logEntry.error_message = fetchErr.message;
        }
      }
    }

    // Save log
    await supabaseAdmin.from("dhis2_export_log").insert({
      ...logEntry,
      response_data: dhis2Response,
      completed_at: new Date().toISOString(),
    });

    return new Response(
      JSON.stringify({
        success: true,
        period,
        dry_run: dryRun,
        org_units_processed: allDataValueSets.length,
        total_data_values: logEntry.values_sent,
        data_value_sets: allDataValueSets,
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

function getLastMonthPeriod(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function periodToDates(period: string): { startDate: string; endDate: string } {
  const year = parseInt(period.substring(0, 4));
  const month = parseInt(period.substring(4, 6));
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0, 23, 59, 59);
  return {
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  };
}

async function aggregateForOrgUnit(
  supabase: any,
  org: any,
  deMappings: any[],
  startDate: string,
  endDate: string,
  period: string
): Promise<any[]> {
  const commune = org.pabx_commune;
  const dataValues: any[] = [];

  // 1. Total incidents
  const { count: totalIncidents } = await supabase
    .from("incidents")
    .select("*", { count: "exact", head: true })
    .eq("commune", commune)
    .gte("created_at", startDate)
    .lte("created_at", endDate);

  addDataValue(dataValues, deMappings, "NB_INCIDENTS_TOTAL", totalIncidents || 0);

  // 2. Incidents by priority
  for (const priority of ["critical", "high", "medium", "low"]) {
    const { count } = await supabase
      .from("incidents")
      .select("*", { count: "exact", head: true })
      .eq("commune", commune)
      .eq("priority", priority)
      .gte("created_at", startDate)
      .lte("created_at", endDate);

    addDataValue(dataValues, deMappings, `NB_INCIDENTS_${priority.toUpperCase()}`, count || 0);
  }

  // 3. Resolved incidents
  const { count: resolvedCount } = await supabase
    .from("incidents")
    .select("*", { count: "exact", head: true })
    .eq("commune", commune)
    .eq("status", "resolved")
    .gte("created_at", startDate)
    .lte("created_at", endDate);

  addDataValue(dataValues, deMappings, "NB_INCIDENTS_RESOLVED", resolvedCount || 0);

  // 4. Taux de résolution
  if (totalIncidents && totalIncidents > 0) {
    const taux = Math.round(((resolvedCount || 0) / totalIncidents) * 100);
    addDataValue(dataValues, deMappings, "TAUX_RESOLUTION", taux);
  }

  // 5. SOS calls
  const { count: totalCalls } = await supabase
    .from("call_history")
    .select("*", { count: "exact", head: true })
    .eq("commune", commune)
    .gte("created_at", startDate)
    .lte("created_at", endDate);

  addDataValue(dataValues, deMappings, "NB_APPELS_SOS", totalCalls || 0);

  // 6. Missed calls
  const { count: missedCalls } = await supabase
    .from("call_history")
    .select("*", { count: "exact", head: true })
    .eq("commune", commune)
    .eq("status", "missed")
    .gte("created_at", startDate)
    .lte("created_at", endDate);

  addDataValue(dataValues, deMappings, "NB_APPELS_MANQUES", missedCalls || 0);

  // 7. Dispatches completed
  const { data: dispatches } = await supabase
    .from("dispatches")
    .select("id, dispatched_at, arrived_at, status, incident_id")
    .eq("status", "completed")
    .gte("created_at", startDate)
    .lte("created_at", endDate);

  // Filter by commune via incident
  let dispatchesForCommune = 0;
  let totalResponseTimeMin = 0;
  let responseTimeCount = 0;

  if (dispatches) {
    for (const d of dispatches) {
      const { data: inc } = await supabase
        .from("incidents")
        .select("commune")
        .eq("id", d.incident_id)
        .single();

      if (inc?.commune === commune) {
        dispatchesForCommune++;
        if (d.arrived_at && d.dispatched_at) {
          const diffMs = new Date(d.arrived_at).getTime() - new Date(d.dispatched_at).getTime();
          totalResponseTimeMin += diffMs / 60000;
          responseTimeCount++;
        }
      }
    }
  }

  addDataValue(dataValues, deMappings, "NB_DISPATCHES_COMPLETES", dispatchesForCommune);

  // 8. Temps moyen de réponse
  if (responseTimeCount > 0) {
    const avgTime = Math.round(totalResponseTimeMin / responseTimeCount);
    addDataValue(dataValues, deMappings, "TEMPS_REPONSE_MOYEN_MIN", avgTime);
  }

  // 9. Signalements
  const { count: signalements } = await supabase
    .from("signalements")
    .select("*", { count: "exact", head: true })
    .eq("commune", commune)
    .gte("created_at", startDate)
    .lte("created_at", endDate);

  addDataValue(dataValues, deMappings, "NB_SIGNALEMENTS", signalements || 0);

  // 10. Lits disponibles (snapshot)
  const { data: structures } = await supabase
    .from("health_structures")
    .select("available_beds")
    .ilike("address", `%${commune}%`);

  const totalBeds = structures?.reduce((s: number, st: any) => s + (st.available_beds || 0), 0) || 0;
  addDataValue(dataValues, deMappings, "NB_LITS_DISPONIBLES", totalBeds);

  return dataValues;
}

function addDataValue(
  dataValues: any[],
  deMappings: any[],
  indicatorCode: string,
  value: number
) {
  const mapping = deMappings.find((m) => m.pabx_indicator_code === indicatorCode);
  dataValues.push({
    dataElement: mapping?.dhis2_data_element_uid || indicatorCode,
    categoryOptionCombo: mapping?.dhis2_category_combo_uid || undefined,
    pabxIndicator: indicatorCode,
    value,
    mapped: !!mapping,
  });
}
