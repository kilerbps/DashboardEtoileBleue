// Edge Function: get-patient-timeline
// Returns the FULL timeline (centrale + terrain + hospital) for a patient (citizen).
// Aggregates: incidents, dispatches (hospital_data complet), dispatch_timeline,
// incident_assessments, hospital_reports, call_history.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

interface TimelineEvent {
  at: string;
  source: "centrale" | "terrain" | "hopital" | "systeme";
  category: string;
  title: string;
  description?: string;
  metadata?: Record<string, unknown>;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "missing_auth" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify caller identity
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "invalid_auth" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const callerId = userData.user.id;

    // Parse params
    const url = new URL(req.url);
    let incidentId = url.searchParams.get("incident_id");
    let dispatchId = url.searchParams.get("dispatch_id");

    if (!incidentId && !dispatchId && req.method === "POST") {
      try {
        const body = await req.json();
        incidentId = body.incident_id ?? incidentId;
        dispatchId = body.dispatch_id ?? dispatchId;
      } catch (_) { /* noop */ }
    }

    if (!incidentId && !dispatchId) {
      return new Response(
        JSON.stringify({ error: "incident_id_or_dispatch_id_required" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const admin = createClient(supabaseUrl, serviceKey);

    // Resolve incident
    let incident: any = null;
    if (incidentId) {
      const { data } = await admin
        .from("incidents")
        .select("*")
        .eq("id", incidentId)
        .maybeSingle();
      incident = data;
    } else if (dispatchId) {
      const { data: d } = await admin
        .from("dispatches")
        .select("incident_id")
        .eq("id", dispatchId)
        .maybeSingle();
      if (d?.incident_id) {
        const { data } = await admin
          .from("incidents")
          .select("*")
          .eq("id", d.incident_id)
          .maybeSingle();
        incident = data;
        incidentId = d.incident_id;
      }
    }

    if (!incident) {
      return new Response(JSON.stringify({ error: "incident_not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Authorization: caller must be the citizen owner OR an operator/admin
    const { data: callerProfile } = await admin
      .from("users_directory")
      .select("role")
      .eq("auth_user_id", callerId)
      .maybeSingle();
    const callerRole = callerProfile?.role ?? null;
    const isOperator = ["call_center", "admin", "superviseur"].includes(
      callerRole ?? "",
    );
    const isOwner = incident.citizen_id && incident.citizen_id === callerId;

    if (!isOwner && !isOperator) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch related data
    const [dispatchesRes, timelineRes, assessmentsRes, reportsRes, callsRes] =
      await Promise.all([
        admin
          .from("dispatches")
          .select(
            "id, status, hospital_status, hospital_data, hospital_notes, hospital_responded_at, admission_recorded_at, dispatched_at, arrived_at, completed_at, assigned_structure_id, assigned_structure_name, assigned_structure_type, assigned_structure_address, assigned_structure_phone, unit_id, created_at, updated_at",
          )
          .eq("incident_id", incident.id)
          .order("created_at", { ascending: true }),
        admin
          .from("dispatch_timeline")
          .select("*")
          .eq("incident_id", incident.id)
          .order("created_at", { ascending: true }),
        admin
          .from("incident_assessments")
          .select("*")
          .eq("incident_id", incident.id)
          .order("assessed_at", { ascending: true }),
        admin
          .from("hospital_reports")
          .select("*")
          .eq("incident_id", incident.id)
          .order("sent_at", { ascending: true }),
        admin
          .from("call_history")
          .select(
            "id, status, call_type, started_at, answered_at, ended_at, duration_seconds, role",
          )
          .eq("incident_id", incident.id)
          .order("started_at", { ascending: true }),
      ]);

    const dispatches = dispatchesRes.data ?? [];
    const timelineRows = timelineRes.data ?? [];
    const assessments = assessmentsRes.data ?? [];
    const reports = reportsRes.data ?? [];
    const calls = callsRes.data ?? [];

    // Build unified timeline
    const events: TimelineEvent[] = [];

    // Incident creation
    events.push({
      at: incident.created_at,
      source: "centrale",
      category: "incident_created",
      title: "Alerte enregistrée",
      description: incident.description ?? incident.title,
      metadata: {
        reference: incident.reference,
        type: incident.type,
        priority: incident.priority,
      },
    });

    // Calls
    for (const c of calls) {
      events.push({
        at: c.started_at,
        source: "centrale",
        category: "call",
        title: c.status === "completed"
          ? "Appel avec opérateur terminé"
          : `Appel ${c.status}`,
        metadata: {
          duration_seconds: c.duration_seconds,
          call_type: c.call_type,
        },
      });
    }

    // Dispatches + hospital_data
    for (const d of dispatches) {
      events.push({
        at: d.dispatched_at ?? d.created_at,
        source: "terrain",
        category: "dispatch_created",
        title: "Équipe de secours assignée",
        description: d.assigned_structure_name
          ? `Structure : ${d.assigned_structure_name}`
          : undefined,
        metadata: {
          dispatch_id: d.id,
          structure_type: d.assigned_structure_type,
          structure_phone: d.assigned_structure_phone,
        },
      });

      if (d.arrived_at) {
        events.push({
          at: d.arrived_at,
          source: "terrain",
          category: "on_scene",
          title: "Équipe arrivée sur place",
        });
      }

      // Hospital responded
      if (d.hospital_responded_at && d.hospital_status) {
        events.push({
          at: d.hospital_responded_at,
          source: "hopital",
          category: `hospital_${d.hospital_status}`,
          title: d.hospital_status === "accepted"
            ? "Hôpital a accepté la prise en charge"
            : d.hospital_status === "refused"
            ? "Hôpital a refusé la prise en charge"
            : `Hôpital : ${d.hospital_status}`,
          metadata: { structure: d.assigned_structure_name },
        });
      }

      // Hospital_data full breakdown
      const hd = (d.hospital_data ?? {}) as Record<string, any>;

      if (hd.arrivalTime || d.admission_recorded_at) {
        events.push({
          at: d.admission_recorded_at ?? new Date().toISOString(),
          source: "hopital",
          category: "admission",
          title: "Admission à l'hôpital",
          description: hd.admissionService
            ? `Service : ${hd.admissionService}`
            : undefined,
          metadata: {
            arrivalMode: hd.arrivalMode,
            arrivalState: hd.arrivalState,
            admissionService: hd.admissionService,
            arrivalTime: hd.arrivalTime,
          },
        });
      }

      if (hd.triageRecordedAt || hd.triageLevel) {
        events.push({
          at: hd.triageRecordedAt ?? d.updated_at,
          source: "hopital",
          category: "triage",
          title: `Triage : niveau ${hd.triageLevel ?? "—"}`,
          description: hd.provisionalDiagnosis,
          metadata: {
            triageLevel: hd.triageLevel,
            symptoms: hd.symptoms,
            provisionalDiagnosis: hd.provisionalDiagnosis,
            triageNotes: hd.triageNotes,
            vitals: hd.vitals,
          },
        });
      }

      // PEC observations / exams / treatments (each item with timestamp if present)
      const collections: Array<[string, string, string]> = [
        ["observations", "observation", "Observation clinique"],
        ["exams", "exam", "Examen réalisé"],
        ["treatments", "treatment", "Traitement administré"],
      ];
      for (const [key, cat, label] of collections) {
        const arr = Array.isArray(hd[key]) ? hd[key] : [];
        for (const item of arr) {
          events.push({
            at: item?.at ?? item?.timestamp ?? d.updated_at,
            source: "hopital",
            category: cat,
            title: label,
            description: typeof item === "string" ? item : item?.label ?? item?.description ?? item?.name,
            metadata: typeof item === "object" ? item : { value: item },
          });
        }
      }

      if (hd.monitoringNotes || hd.status === "monitoring") {
        events.push({
          at: d.updated_at,
          source: "hopital",
          category: "monitoring",
          title: "Patient sous monitoring",
          description: hd.monitoringNotes,
          metadata: { transferInfo: hd.transferInfo },
        });
      }

      if (hd.dischargedAt || hd.dischargeType) {
        events.push({
          at: hd.dischargedAt ?? d.completed_at ?? d.updated_at,
          source: "hopital",
          category: "discharge",
          title: hd.dischargeType === "guerison"
            ? "Sortie : guérison"
            : hd.dischargeType === "transfert"
            ? "Sortie : transfert"
            : hd.dischargeType === "deces"
            ? "Sortie : décès"
            : hd.dischargeType === "sortie_contre_avis"
            ? "Sortie contre avis médical"
            : "Clôture du dossier hospitalier",
          description: hd.dischargeNotes,
          metadata: { dischargeType: hd.dischargeType },
        });
      }

      if (d.completed_at) {
        events.push({
          at: d.completed_at,
          source: "terrain",
          category: "mission_completed",
          title: "Mission terminée",
        });
      }
    }

    // Field timeline events created by rescuers / hospital
    for (const t of timelineRows) {
      events.push({
        at: t.created_at,
        source: "terrain",
        category: t.event_type ?? "note",
        title: t.title,
        description: t.description ?? undefined,
        metadata: t.metadata ?? undefined,
      });
    }

    // Assessments (vitals / triage from rescuer)
    for (const a of assessments) {
      events.push({
        at: a.assessed_at,
        source: "terrain",
        category: "assessment",
        title: "Évaluation médicale terrain",
        description: a.injuries_description ?? a.notes ?? undefined,
        metadata: {
          consciousness_level: a.consciousness_level,
          breathing_status: a.breathing_status,
          pulse_status: a.pulse_status,
          severity_score: a.severity_score,
          vital_signs: a.vital_signs,
          evacuation_required: a.evacuation_required,
        },
      });
    }

    // Hospital final reports
    for (const r of reports) {
      events.push({
        at: r.sent_at,
        source: "hopital",
        category: "final_report",
        title: "Rapport final envoyé par l'hôpital",
        description: r.summary ?? undefined,
        metadata: { report_data: r.report_data },
      });
    }

    // Sort
    events.sort((a, b) =>
      new Date(a.at).getTime() - new Date(b.at).getTime()
    );

    return new Response(
      JSON.stringify({
        success: true,
        incident: {
          id: incident.id,
          reference: incident.reference,
          title: incident.title,
          type: incident.type,
          status: incident.status,
          priority: incident.priority,
          created_at: incident.created_at,
          resolved_at: incident.resolved_at,
        },
        dispatches: dispatches.map((d) => ({
          id: d.id,
          status: d.status,
          hospital_status: d.hospital_status,
          structure_name: d.assigned_structure_name,
          structure_type: d.assigned_structure_type,
          structure_phone: d.assigned_structure_phone,
          structure_address: d.assigned_structure_address,
          hospital_data: d.hospital_data ?? {},
        })),
        events,
        reports: reports.map((r) => ({
          id: r.id,
          sent_at: r.sent_at,
          summary: r.summary,
          report_data: r.report_data,
        })),
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e: any) {
    console.error("get-patient-timeline error", e);
    return new Response(
      JSON.stringify({ error: "internal_error", detail: String(e?.message ?? e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
