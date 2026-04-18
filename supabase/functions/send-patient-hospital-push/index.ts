// Sends a push notification to the citizen (patient) when hospital_data.status changes.
// Called by the trg_notify_patient_hospital_status trigger.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const STATUS_LABELS: Record<string, { title: string; body: string }> = {
  admis: {
    title: "Patient admis à l'hôpital",
    body: "Votre dossier hospitalier vient d'être ouvert.",
  },
  triage: {
    title: "Triage en cours",
    body: "L'équipe médicale évalue la priorité de la prise en charge.",
  },
  prise_en_charge: {
    title: "Prise en charge démarrée",
    body: "Les soins ont commencé. Suivez la chronologie en temps réel.",
  },
  monitoring: {
    title: "Patient sous monitoring",
    body: "L'équipe surveille votre état en continu.",
  },
  termine: {
    title: "Dossier hospitalier clôturé",
    body: "La prise en charge est terminée. Consultez le rapport final.",
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { record, old_record } = await req.json();
    if (!record?.id) {
      return new Response(JSON.stringify({ error: "missing_record" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const newStatus = record?.hospital_data?.status ?? null;
    const oldStatus = old_record?.hospital_data?.status ?? null;
    if (!newStatus || newStatus === oldStatus) {
      return new Response(JSON.stringify({ skipped: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const labels = STATUS_LABELS[newStatus] ?? {
      title: "Mise à jour hospitalière",
      body: `Nouveau statut : ${newStatus}`,
    };

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    // Resolve citizen via incident
    const { data: incident } = await admin
      .from("incidents")
      .select("id, citizen_id, reference, title")
      .eq("id", record.incident_id)
      .maybeSingle();

    if (!incident?.citizen_id) {
      return new Response(JSON.stringify({ skipped: "no_citizen" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // In-app notification
    await admin.from("notifications").insert({
      user_id: incident.citizen_id,
      title: labels.title,
      message: labels.body,
      body: labels.body,
      type: "hospital_status",
      reference_id: record.id,
    });

    // Forward to FCM push function (best-effort)
    try {
      await fetch(
        `${supabaseUrl}/functions/v1/send-dispatch-push`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceKey}`,
          },
          body: JSON.stringify({
            record: {
              id: record.id,
              status: `hospital_${newStatus}`,
              incident_id: record.incident_id,
              unit_id: record.unit_id,
              citizen_id: incident.citizen_id,
              title: labels.title,
              body: labels.body,
            },
          }),
        },
      );
    } catch (e) {
      console.warn("FCM forward failed", e);
    }

    return new Response(
      JSON.stringify({ success: true, status: newStatus }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e: any) {
    console.error("send-patient-hospital-push error", e);
    return new Response(
      JSON.stringify({ error: "internal_error", detail: String(e?.message ?? e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
