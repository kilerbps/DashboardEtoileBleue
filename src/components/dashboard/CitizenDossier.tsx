/**
 * CitizenDossier — Dossier complet citoyen
 * 3 phases: Centrale → Terrain → Hôpital
 * Avec timeline unifiée et export PDF
 */

import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  X, Printer, Phone, Radio, Building2, Clock, Heart, Stethoscope, Activity,
  ClipboardList, Thermometer, FileText, User, AlertCircle, CheckCircle,
  Ambulance, Shield, MapPin, MessageSquare, Mic, PhoneCall, Siren,
  ChevronRight, Download,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface CitizenDossierProps {
  incidentId: string;
  incidentRef: string;
  citizenName?: string;
  citizenPhone?: string;
  onClose: () => void;
}

// ── Types ──
interface CallRecord {
  id: string; channel_name: string; caller_name: string | null; caller_phone: string | null;
  call_type: string; status: string; started_at: string; answered_at: string | null;
  ended_at: string | null; duration_seconds: number | null; operator_name?: string;
  notes: string | null; commune: string | null;
}

interface SOSResponse {
  question_key: string; question_text: string; answer: string | null; answered_at: string | null;
  gravity_score: number | null; gravity_level: string | null;
}

interface Transcription {
  id: string; speaker: string; content: string; created_at: string; operator_name: string | null;
}

interface DispatchRecord {
  id: string; status: string; dispatched_at: string; arrived_at: string | null; completed_at: string | null;
  unit_callsign: string; unit_type: string; rescuer_name: string | null;
  dispatched_by_name: string | null;
  assigned_structure_name: string | null; hospital_status: string | null;
  hospital_notes: string | null; hospital_responded_at: string | null;
  hospital_data: any; notes: string | null;
  admission_recorded_at?: string | null;
}

interface TimelineEntry {
  id: string; title: string; description: string | null; event_type: string;
  created_at: string; creator_name: string; dispatch_id: string;
  metadata?: any;
}

interface Assessment {
  id: string; consciousness_level: string; breathing_status: string; pulse_status: string | null;
  severity_score: number; evacuation_required: boolean; evacuation_reason: string | null;
  injuries_description: string | null;
  initial_actions: string | null; notes: string | null; vital_signs: any;
  assessed_at: string; assessed_by_name: string; dispatch_id: string;
}

interface Report {
  id: string; report_data: any; summary: string | null; sent_at: string; sent_by_name: string;
  structure_name: string | null;
}

interface FieldReport {
  id: string; category: string; description: string; severity: string; status: string | null;
  created_at: string; reporter_name: string; media_urls: string[] | null;
  location_lat: number | null; location_lng: number | null;
}

interface IncidentInfo {
  id: string; reference: string; title: string; type: string; priority: string; status: string;
  description: string | null; caller_name: string | null; caller_phone: string | null;
  location_address: string | null; location_lat: number | null; location_lng: number | null;
  commune: string | null; created_at: string; resolved_at: string | null;
  assigned_operator_name: string | null;
}

type Tab = "overview" | "centrale" | "terrain" | "hopital" | "timeline";

const PRIORITY_STYLES: Record<string, string> = {
  critical: "bg-critical/10 text-critical border-critical/30",
  high: "bg-warning/10 text-warning border-warning/30",
  medium: "bg-primary/10 text-primary border-primary/30",
  low: "bg-muted text-muted-foreground border-border",
};

const STATUS_LABELS: Record<string, string> = {
  new: "Nouveau", pending: "En attente", in_progress: "En cours", dispatched: "Dispatché",
  en_route: "En route", arrived: "Arrivé", on_scene: "Sur zone", investigating: "Investigation",
  en_route_hospital: "→ Hôpital", arrived_hospital: "À l'hôpital", ended: "Terminé", resolved: "Résolu", archived: "Archivé",
};

export function CitizenDossier({ incidentId, incidentRef, citizenName, citizenPhone, onClose }: CitizenDossierProps) {
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(true);
  const [incident, setIncident] = useState<IncidentInfo | null>(null);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [sosResponses, setSOSResponses] = useState<SOSResponse[]>([]);
  const [transcriptions, setTranscriptions] = useState<Transcription[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [fieldReports, setFieldReports] = useState<FieldReport[]>([]);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadAll();
  }, [incidentId]);

  const loadAll = async () => {
    setLoading(true);

    // Parallel fetch all data
    const [incRes, callsRes, sosRes, transRes, dispRes] = await Promise.all([
      supabase.from("incidents").select("*").eq("id", incidentId).single(),
      supabase.from("call_history").select("*").eq("incident_id", incidentId).order("started_at", { ascending: true }),
      supabase.from("sos_responses").select("*").eq("incident_id", incidentId).order("created_at", { ascending: true }),
      supabase.from("call_transcriptions").select("*").eq("incident_id", incidentId).order("created_at", { ascending: true }),
      supabase.from("dispatches").select("*, units!dispatches_unit_id_fkey(callsign, type)").eq("incident_id", incidentId).order("dispatched_at", { ascending: true }),
    ]);

    const dispatchIds = (dispRes.data || []).map((d: any) => d.id);

    const [tlRes, assessRes, reportRes, fieldRepRes] = await Promise.all([
      dispatchIds.length > 0
        ? supabase.from("dispatch_timeline").select("*").in("dispatch_id", dispatchIds).order("created_at", { ascending: true })
        : Promise.resolve({ data: [] }),
      dispatchIds.length > 0
        ? supabase.from("incident_assessments").select("*").in("dispatch_id", dispatchIds).order("assessed_at", { ascending: true })
        : Promise.resolve({ data: [] }),
      dispatchIds.length > 0
        ? supabase.from("hospital_reports").select("*, health_structures(name)").in("dispatch_id", dispatchIds).order("sent_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      dispatchIds.length > 0
        ? supabase.from("field_reports").select("*").in("dispatch_id", dispatchIds).order("created_at", { ascending: true })
        : Promise.resolve({ data: [] }),
    ]);

    // Resolve user names
    const userIds = new Set<string>();
    if (incRes.data?.assigned_operator_id) userIds.add(incRes.data.assigned_operator_id);
    (callsRes.data || []).forEach((c: any) => { if (c.operator_id) userIds.add(c.operator_id); });
    (dispRes.data || []).forEach((d: any) => { if (d.rescuer_id) userIds.add(d.rescuer_id); if (d.dispatched_by) userIds.add(d.dispatched_by); });
    ((tlRes as any).data || []).forEach((t: any) => userIds.add(t.created_by));
    ((assessRes as any).data || []).forEach((a: any) => userIds.add(a.assessed_by));
    ((reportRes as any).data || []).forEach((r: any) => { if (r.sent_by) userIds.add(r.sent_by); });
    ((fieldRepRes as any).data || []).forEach((f: any) => { if (f.user_id) userIds.add(f.user_id); });

    let userMap: Record<string, string> = {};
    if (userIds.size > 0) {
      const { data: users } = await supabase
        .from("users_directory")
        .select("auth_user_id, first_name, last_name, role, matricule")
        .in("auth_user_id", Array.from(userIds));
      if (users) {
        users.forEach(u => {
          const name = `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.matricule || "Inconnu";
          userMap[u.auth_user_id!] = name;
        });
      }
    }

    // Set incident
    if (incRes.data) {
      setIncident({
        ...incRes.data,
        assigned_operator_name: incRes.data.assigned_operator_id ? (userMap[incRes.data.assigned_operator_id] || null) : null,
      } as any);
    }

    // Set calls
    setCalls((callsRes.data || []).map((c: any) => ({
      ...c,
      operator_name: c.operator_id ? userMap[c.operator_id] : null,
    })));

    // Set SOS
    setSOSResponses((sosRes.data || []).map((s: any) => ({
      question_key: s.question_key, question_text: s.question_text,
      answer: s.answer, answered_at: s.answered_at,
      gravity_score: s.gravity_score, gravity_level: s.gravity_level,
    })));

    // Set transcriptions
    setTranscriptions((transRes.data || []).map((t: any) => ({
      id: t.id, speaker: t.speaker, content: t.content, created_at: t.created_at,
      operator_name: t.operator_name || (t.operator_id ? userMap[t.operator_id] : null),
    })));

    // Set dispatches
    setDispatches((dispRes.data || []).map((d: any) => ({
      id: d.id, status: d.status, dispatched_at: d.dispatched_at,
      arrived_at: d.arrived_at, completed_at: d.completed_at,
      unit_callsign: d.units?.callsign || "N/A", unit_type: d.units?.type || "N/A",
      rescuer_name: d.rescuer_id ? userMap[d.rescuer_id] : null,
      dispatched_by_name: d.dispatched_by ? userMap[d.dispatched_by] : null,
      assigned_structure_name: d.assigned_structure_name,
      hospital_status: d.hospital_status, hospital_data: d.hospital_data,
      hospital_notes: d.hospital_notes, hospital_responded_at: d.hospital_responded_at,
      notes: d.notes,
    })));

    // Set timeline
    setTimeline(((tlRes as any).data || []).map((t: any) => ({
      ...t, creator_name: userMap[t.created_by] || "Système", dispatch_id: t.dispatch_id,
    })));

    // Set assessments
    setAssessments(((assessRes as any).data || []).map((a: any) => ({
      ...a, assessed_by_name: userMap[a.assessed_by] || "Inconnu", dispatch_id: a.dispatch_id,
    })));

    // Set reports
    setReports(((reportRes as any).data || []).map((r: any) => ({
      ...r,
      sent_by_name: r.sent_by ? (userMap[r.sent_by] || "Inconnu") : "Système",
      structure_name: r.health_structures?.name || null,
    })));

    // Set field reports
    setFieldReports(((fieldRepRes as any).data || []).map((f: any) => ({
      id: f.id, category: f.category, description: f.description,
      severity: f.severity, status: f.status, created_at: f.created_at,
      reporter_name: f.user_id ? userMap[f.user_id] : "Inconnu",
      media_urls: f.media_urls, location_lat: f.location_lat, location_lng: f.location_lng,
    })));

    setLoading(false);
  };

  // ── Unified Timeline for overview ──
  const unifiedTimeline = (() => {
    const items: { time: string; phase: string; label: string; detail?: string; actor?: string }[] = [];

    // Incident created
    if (incident) {
      items.push({ time: incident.created_at, phase: "centrale", label: "Appel reçu", detail: `${incident.type} — ${incident.caller_name || "Anonyme"}`, actor: "Système" });
    }

    // Calls
    calls.forEach(c => {
      if (c.answered_at) items.push({ time: c.answered_at, phase: "centrale", label: "Appel décroché", actor: c.operator_name || undefined });
      if (c.ended_at) items.push({ time: c.ended_at, phase: "centrale", label: "Appel terminé", detail: c.duration_seconds ? `${c.duration_seconds}s` : undefined });
    });

    // Dispatches
    dispatches.forEach(d => {
      items.push({ time: d.dispatched_at, phase: "terrain", label: `Unité ${d.unit_callsign} déployée` });
      if (d.arrived_at) items.push({ time: d.arrived_at, phase: "terrain", label: `${d.unit_callsign} arrivée sur zone` });
      if (d.assigned_structure_name) items.push({ time: d.dispatched_at, phase: "hopital", label: `Structure assignée: ${d.assigned_structure_name}` });
      if (d.completed_at) items.push({ time: d.completed_at, phase: "terrain", label: "Mission terminée" });
    });

    // Timeline events
    timeline.forEach(t => {
      items.push({ time: t.created_at, phase: "terrain", label: t.title, detail: t.description || undefined, actor: t.creator_name });
    });

    // Hospital
    dispatches.forEach(d => {
      if (d.hospital_data?.timeline && Array.isArray(d.hospital_data.timeline)) {
        d.hospital_data.timeline.forEach((h: any) => {
          items.push({ time: h.timestamp || d.dispatched_at, phase: "hopital", label: h.action || h.type || "Événement", actor: h.user || "Hôpital" });
        });
      }
    });

    // Resolved
    if (incident?.resolved_at) {
      items.push({ time: incident.resolved_at, phase: "centrale", label: "Incident résolu" });
    }

    return items.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
  })();

  const fmtDate = (d: string) => new Date(d).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const fmtTime = (d: string) => new Date(d).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  const phaseIcon = (p: string) => {
    if (p === "centrale") return <Phone className="w-3 h-3 text-primary" />;
    if (p === "terrain") return <Siren className="w-3 h-3 text-warning" />;
    return <Building2 className="w-3 h-3 text-success" />;
  };
  const phaseColor = (p: string) => p === "centrale" ? "border-primary/40" : p === "terrain" ? "border-warning/40" : "border-success/40";

  // ── PDF Export ──
  const handleExportPDF = () => {
    const pw = window.open("", "_blank");
    if (!pw) { toast.error("Popup bloquée"); return; }
    const now = new Date().toLocaleString("fr-FR");

    pw.document.write(`<!DOCTYPE html><html><head><title>Dossier ${incidentRef}</title>
      <style>
        *{margin:0;padding:0;box-sizing:border-box}
        body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:11px;color:#1a1a2e;padding:20px}
        h1{font-size:16px;margin-bottom:4px}h2{font-size:13px;margin:14px 0 6px;padding-bottom:3px;border-bottom:1px solid #ddd;color:#333}
        h3{font-size:11px;margin:8px 0 4px;color:#555}
        .header{border-bottom:2px solid #2563eb;padding-bottom:8px;margin-bottom:12px}
        .meta{color:#666;font-size:10px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:3px 16px}
        .label{color:#888}.value{font-weight:600}
        .badge{display:inline-block;padding:1px 6px;border-radius:3px;font-size:10px;font-weight:600}
        .badge-critical{background:#fee;color:#c00}.badge-high{background:#fff3e0;color:#e65100}
        .badge-medium{background:#e3f2fd;color:#1565c0}.badge-low{background:#f5f5f5;color:#666}
        table{width:100%;border-collapse:collapse;margin:4px 0}
        td,th{padding:3px 6px;border:1px solid #e0e0e0;text-align:left;font-size:10px}
        th{background:#f5f5f5;font-weight:600}
        .tl-item{display:flex;gap:8px;padding:3px 0;border-bottom:1px solid #f0f0f0}
        .tl-time{color:#888;font-family:monospace;min-width:130px;font-size:10px}
        .tl-phase{font-size:9px;padding:1px 4px;border-radius:2px;font-weight:600;min-width:60px;text-align:center}
        .tl-centrale{background:#e3f2fd;color:#1565c0}.tl-terrain{background:#fff3e0;color:#e65100}.tl-hopital{background:#e8f5e9;color:#2e7d32}
        .tl-who{color:#2563eb;font-size:10px}
        .footer{margin-top:20px;padding-top:8px;border-top:1px solid #ddd;color:#999;font-size:9px;text-align:center}
        @media print{body{padding:0}}
      </style></head><body>`);

    // Header
    pw.document.write(`<div class="header"><h1>📋 Dossier Citoyen Complet</h1>
      <div class="meta">Réf: ${incidentRef} · Patient: ${citizenName || "N/A"} · Tél: ${citizenPhone || "N/A"}</div>
      <div class="meta">Exporté le ${now}</div></div>`);

    // Incident info
    if (incident) {
      pw.document.write(`<h2>🔔 Informations Incident</h2><div class="grid">
        <div><span class="label">Type:</span> <span class="value">${incident.type}</span></div>
        <div><span class="label">Priorité:</span> <span class="badge badge-${incident.priority}">${incident.priority.toUpperCase()}</span></div>
        <div><span class="label">Statut:</span> <span class="value">${STATUS_LABELS[incident.status] || incident.status}</span></div>
        <div><span class="label">Commune:</span> <span class="value">${incident.commune || "N/A"}</span></div>
        <div><span class="label">Créé:</span> <span class="value">${fmtDate(incident.created_at)}</span></div>
        ${incident.resolved_at ? `<div><span class="label">Résolu:</span> <span class="value">${fmtDate(incident.resolved_at)}</span></div>` : ""}
        ${incident.assigned_operator_name ? `<div><span class="label">Opérateur:</span> <span class="value">${incident.assigned_operator_name}</span></div>` : ""}
        ${incident.description ? `<div><span class="label">Description:</span> ${incident.description}</div>` : ""}
      </div>`);
    }

    // Calls
    if (calls.length > 0) {
      pw.document.write(`<h2>📞 Appels (${calls.length})</h2><table><tr><th>Heure</th><th>Type</th><th>Statut</th><th>Durée</th><th>Opérateur</th></tr>`);
      calls.forEach(c => pw.document.write(`<tr><td>${fmtDate(c.started_at)}</td><td>${c.call_type}</td><td>${c.status}</td><td>${c.duration_seconds ? c.duration_seconds + "s" : "—"}</td><td>${c.operator_name || "—"}</td></tr>`));
      pw.document.write(`</table>`);
    }

    // SOS
    if (sosResponses.length > 0) {
      pw.document.write(`<h2>🆘 Triage SOS</h2><table><tr><th>Question</th><th>Réponse</th><th>Score</th></tr>`);
      sosResponses.forEach(s => pw.document.write(`<tr><td>${s.question_text}</td><td>${s.answer || "—"}</td><td>${s.gravity_score ?? "—"}</td></tr>`));
      pw.document.write(`</table>`);
    }

    // Dispatches with inline assessments & timeline
    dispatches.forEach((d, i) => {
      const dispTimeline = timeline.filter(t => t.dispatch_id === d.id);
      const dispAssessments = assessments.filter(a => a.dispatch_id === d.id);

      pw.document.write(`<h2>🚑 Intervention #${i + 1} — ${d.unit_callsign}</h2><div class="grid">
        <div><span class="label">Unité:</span> <span class="value">${d.unit_callsign} (${d.unit_type})</span></div>
        <div><span class="label">Statut:</span> <span class="value">${d.status}</span></div>
        <div><span class="label">Déployé:</span> <span class="value">${fmtDate(d.dispatched_at)}</span></div>
        ${d.dispatched_by_name ? `<div><span class="label">Dispatché par:</span> <span class="value">${d.dispatched_by_name}</span></div>` : ""}
        ${d.arrived_at ? `<div><span class="label">Arrivé sur zone:</span> <span class="value">${fmtDate(d.arrived_at)}</span></div>` : ""}
        ${d.completed_at ? `<div><span class="label">Mission terminée:</span> <span class="value">${fmtDate(d.completed_at)}</span></div>` : ""}
        ${d.rescuer_name ? `<div><span class="label">Secouriste:</span> <span class="value">${d.rescuer_name}</span></div>` : ""}
        ${d.assigned_structure_name ? `<div><span class="label">Structure:</span> <span class="value">${d.assigned_structure_name}</span></div>` : ""}
        ${d.hospital_status ? `<div><span class="label">Réponse hôpital:</span> <span class="value">${d.hospital_status}</span></div>` : ""}
        ${d.arrived_at && d.dispatched_at ? `<div><span class="label">Temps de réponse:</span> <span class="value">${Math.round((new Date(d.arrived_at).getTime() - new Date(d.dispatched_at).getTime()) / 60000)} min</span></div>` : ""}
        ${d.notes ? `<div><span class="label">Notes:</span> ${d.notes}</div>` : ""}
      </div>`);

      // Inline assessments per dispatch
      if (dispAssessments.length > 0) {
        pw.document.write(`<h3>🩺 Évaluation médicale</h3>`);
        dispAssessments.forEach(a => {
          pw.document.write(`<div class="grid" style="margin-bottom:6px">
            <div><span class="label">Par:</span> <span class="value">${a.assessed_by_name}</span> — ${fmtDate(a.assessed_at)}</div>
            <div><span class="label">Conscience (AVPU):</span> <span class="value">${a.consciousness_level}</span></div>
            <div><span class="label">Respiration:</span> <span class="value">${a.breathing_status}</span></div>
            <div><span class="label">Pouls:</span> <span class="value">${a.pulse_status || "N/A"}</span></div>
            <div><span class="label">Gravité:</span> <span class="value">${a.severity_score}/5</span></div>
            <div><span class="label">Évacuation:</span> <span class="value">${a.evacuation_required ? "OUI" : "Non"}</span></div>
            ${a.evacuation_reason ? `<div><span class="label">Motif:</span> ${a.evacuation_reason}</div>` : ""}
            ${a.injuries_description ? `<div><span class="label">Blessures:</span> ${a.injuries_description}</div>` : ""}
            ${a.initial_actions ? `<div><span class="label">Actions:</span> ${a.initial_actions}</div>` : ""}
            ${a.notes ? `<div><span class="label">Notes:</span> ${a.notes}</div>` : ""}
          </div>`);
          if (a.vital_signs && Object.keys(a.vital_signs).length > 0) {
            const v = a.vital_signs;
            pw.document.write(`<div class="grid">
              ${v.bloodPressure ? `<div><span class="label">TA:</span> <span class="value">${v.bloodPressure}</span></div>` : ""}
              ${v.heartRate ? `<div><span class="label">FC:</span> <span class="value">${v.heartRate} bpm</span></div>` : ""}
              ${v.spO2 ? `<div><span class="label">SpO₂:</span> <span class="value">${v.spO2}%</span></div>` : ""}
              ${v.temperature ? `<div><span class="label">T°:</span> <span class="value">${v.temperature}°C</span></div>` : ""}
              ${v.glasgowScore ? `<div><span class="label">Glasgow:</span> <span class="value">${v.glasgowScore}/15</span></div>` : ""}
              ${v.respiratoryRate ? `<div><span class="label">FR:</span> <span class="value">${v.respiratoryRate}/min</span></div>` : ""}
            </div>`);
          }
        });
      }

      // Inline timeline per dispatch
      if (dispTimeline.length > 0) {
        pw.document.write(`<h3>📝 Journal de bord (${dispTimeline.length} événements)</h3>`);
        dispTimeline.forEach(t => {
          pw.document.write(`<div class="tl-item"><span class="tl-time">${fmtTime(t.created_at)}</span><span class="tl-phase tl-terrain">${t.event_type}</span><span>${t.title}${t.description ? ` — ${t.description}` : ""}</span><span class="tl-who">${t.creator_name}</span></div>`);
        });
      }
    });

    // Field reports
    if (fieldReports.length > 0) {
      pw.document.write(`<h2>📋 Rapports de terrain (${fieldReports.length})</h2><table><tr><th>Date</th><th>Rapporteur</th><th>Catégorie</th><th>Sévérité</th><th>Description</th></tr>`);
      fieldReports.forEach(f => pw.document.write(`<tr><td>${fmtDate(f.created_at)}</td><td>${f.reporter_name}</td><td>${f.category}</td><td>${f.severity}</td><td>${f.description}</td></tr>`));
      pw.document.write(`</table>`);
    }

    // Hospital data
    dispatches.forEach(d => {
      if (d.hospital_data && Object.keys(d.hospital_data).length > 1) {
        const h = d.hospital_data;
        pw.document.write(`<h2>🏥 Données Hospitalières — ${d.assigned_structure_name || "Structure"}</h2><div class="grid">`);
        if (h.arrivalMode) pw.document.write(`<div><span class="label">Mode arrivée:</span> <span class="value">${h.arrivalMode}</span></div>`);
        if (h.arrivalState) pw.document.write(`<div><span class="label">État:</span> <span class="value">${h.arrivalState}</span></div>`);
        if (h.triageLevel) pw.document.write(`<div><span class="label">Triage:</span> <span class="badge badge-${h.triageLevel === "rouge" ? "critical" : h.triageLevel === "orange" ? "high" : "medium"}">${h.triageLevel.toUpperCase()}</span></div>`);
        if (h.provisionalDiagnosis) pw.document.write(`<div><span class="label">Diagnostic:</span> <span class="value">${h.provisionalDiagnosis}</span></div>`);
        pw.document.write(`</div>`);

        if (h.vitals) {
          const v = h.vitals;
          pw.document.write(`<h3>Signes Vitaux</h3><div class="grid">`);
          if (v.bloodPressure) pw.document.write(`<div><span class="label">TA:</span> <span class="value">${v.bloodPressure}</span></div>`);
          if (v.heartRate) pw.document.write(`<div><span class="label">FC:</span> <span class="value">${v.heartRate} bpm</span></div>`);
          if (v.spO2) pw.document.write(`<div><span class="label">SpO₂:</span> <span class="value">${v.spO2}%</span></div>`);
          if (v.temperature) pw.document.write(`<div><span class="label">T°:</span> <span class="value">${v.temperature}°C</span></div>`);
          pw.document.write(`</div>`);
        }
      }
    });

    // Reports
    if (reports.length > 0) {
      pw.document.write(`<h2>📄 Rapports (${reports.length})</h2>`);
      reports.forEach(r => {
        pw.document.write(`<h3>${fmtDate(r.sent_at)} — ${r.sent_by_name}${r.structure_name ? ` (${r.structure_name})` : ""}</h3>`);
        if (r.summary) pw.document.write(`<p>${r.summary}</p>`);
      });
    }

    // Full timeline
    if (unifiedTimeline.length > 0) {
      pw.document.write(`<h2>📜 Chronologie Complète (${unifiedTimeline.length} événements)</h2>`);
      unifiedTimeline.forEach(e => {
        const phaseClass = e.phase === "centrale" ? "tl-centrale" : e.phase === "terrain" ? "tl-terrain" : "tl-hopital";
        pw.document.write(`<div class="tl-item"><span class="tl-time">${fmtDate(e.time)}</span><span class="tl-phase ${phaseClass}">${e.phase === "centrale" ? "Central" : e.phase === "terrain" ? "Terrain" : "Hôpital"}</span><span>${e.label}${e.detail ? ` — ${e.detail}` : ""}</span>${e.actor ? `<span class="tl-who">${e.actor}</span>` : ""}</div>`);
      });
    }

    pw.document.write(`<div class="footer">Dossier Citoyen généré par PABX Étoile Bleue · ${now}</div></body></html>`);
    pw.document.close();
    setTimeout(() => pw.print(), 500);
  };

  const tabs: { key: Tab; label: string; icon: React.ReactNode; count?: number }[] = [
    { key: "overview", label: "Vue d'ensemble", icon: <ClipboardList className="w-3 h-3" /> },
    { key: "centrale", label: "Centrale", icon: <Phone className="w-3 h-3" />, count: calls.length },
    { key: "terrain", label: "Terrain", icon: <Siren className="w-3 h-3" />, count: dispatches.length },
    { key: "hopital", label: "Hôpital", icon: <Building2 className="w-3 h-3" />, count: reports.length },
    { key: "timeline", label: "Chronologie", icon: <Clock className="w-3 h-3" />, count: unifiedTimeline.length },
  ];

  return (
    <div className="fixed inset-0 z-[100] bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-primary/5">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            <div>
              <h2 className="text-sm font-bold text-foreground">Dossier Citoyen Complet</h2>
              <p className="text-[10px] text-muted-foreground">
                {citizenName && <span className="font-medium text-foreground">{citizenName}</span>}
                {citizenPhone && <span> · {citizenPhone}</span>}
                <span> · Réf: {incidentRef}</span>
                {incident && <span> · {STATUS_LABELS[incident.status] || incident.status}</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleExportPDF} disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
              <Printer className="w-3.5 h-3.5" /> Exporter PDF
            </button>
            <button onClick={onClose} className="p-1.5 hover:bg-accent transition-colors">
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border bg-accent/30">
          {tabs.map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={cn("flex items-center gap-1.5 px-4 py-2 text-[10px] font-semibold transition-colors border-b-2",
                tab === t.key ? "text-primary border-primary" : "text-muted-foreground border-transparent hover:text-foreground"
              )}>
              {t.icon} {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className="ml-1 px-1.5 py-px text-[8px] bg-primary/10 text-primary rounded-full">{t.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4" ref={printRef}>
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Activity className="w-5 h-5 text-primary animate-spin mr-2" />
              <span className="text-sm text-muted-foreground">Chargement du dossier complet...</span>
            </div>
          ) : (
            <>
              {/* === OVERVIEW === */}
              {tab === "overview" && (
                <div className="space-y-4">
                  {/* Incident summary */}
                  {incident && (
                    <div className="grid grid-cols-3 gap-4">
                      <SummaryCard icon={<AlertCircle className="w-4 h-4" />} title="Incident" items={[
                        { label: "Type", value: incident.type },
                        { label: "Priorité", value: incident.priority.toUpperCase(), className: incident.priority === "critical" ? "text-critical font-bold" : incident.priority === "high" ? "text-warning font-bold" : "" },
                        { label: "Commune", value: incident.commune || "N/A" },
                        { label: "Créé", value: fmtDate(incident.created_at) },
                      ]} />
                      <SummaryCard icon={<Phone className="w-4 h-4" />} title="Centrale" items={[
                        { label: "Appels", value: `${calls.length}` },
                        { label: "Opérateur", value: incident.assigned_operator_name || "N/A" },
                        { label: "Triage SOS", value: `${sosResponses.length} questions` },
                        { label: "Transcriptions", value: `${transcriptions.length} segments` },
                      ]} />
                      <SummaryCard icon={<Siren className="w-4 h-4" />} title="Intervention" items={[
                        { label: "Dispatches", value: `${dispatches.length}` },
                        { label: "Évaluations", value: `${assessments.length}` },
                        { label: "Rapports", value: `${reports.length}` },
                        { label: "Événements", value: `${unifiedTimeline.length}` },
                      ]} />
                    </div>
                  )}

                  {/* Priority badge */}
                  {incident && (
                    <div className={cn("flex items-center gap-2 px-4 py-2 border", PRIORITY_STYLES[incident.priority] || "bg-muted border-border")}>
                      <Shield className="w-4 h-4" />
                      <span className="text-xs font-bold">{incident.priority.toUpperCase()}</span>
                      <span className="text-xs">— {STATUS_LABELS[incident.status] || incident.status}</span>
                      {incident.resolved_at && <span className="ml-auto text-[10px] text-muted-foreground">Résolu: {fmtDate(incident.resolved_at)}</span>}
                    </div>
                  )}

                  {/* Mini timeline (last 10) */}
                  <div className="border border-border p-3">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Derniers événements
                    </div>
                    <div className="space-y-1">
                      {unifiedTimeline.slice(-10).map((e, i) => (
                        <div key={i} className={cn("flex items-center gap-2 text-[10px] py-1 border-l-2 pl-2", phaseColor(e.phase))}>
                          {phaseIcon(e.phase)}
                          <span className="text-muted-foreground font-mono text-[9px] min-w-[110px]">{fmtDate(e.time)}</span>
                          <span className="text-foreground font-medium">{e.label}</span>
                          {e.actor && <span className="text-primary text-[9px] ml-auto">{e.actor}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* === CENTRALE === */}
              {tab === "centrale" && (
                <div className="space-y-4">
                  {/* Calls */}
                  {calls.length > 0 && (
                    <div className="border border-border p-3">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                        <PhoneCall className="w-3.5 h-3.5" /> Appels ({calls.length})
                      </div>
                      <div className="space-y-2">
                        {calls.map(c => (
                          <div key={c.id} className="flex items-center gap-3 p-2 bg-accent/30 border border-border text-[10px]">
                            <div className={cn("w-2 h-2 rounded-full", c.status === "completed" ? "bg-success" : c.status === "missed" ? "bg-critical" : "bg-warning")} />
                            <div className="flex-1">
                              <div className="font-medium text-foreground">{c.call_type} — {c.status}</div>
                              <div className="text-muted-foreground">{fmtDate(c.started_at)}{c.operator_name && ` · ${c.operator_name}`}</div>
                            </div>
                            {c.duration_seconds && <span className="font-mono text-muted-foreground">{c.duration_seconds}s</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* SOS Responses */}
                  {sosResponses.length > 0 && (
                    <div className="border border-border p-3">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5" /> Triage SOS ({sosResponses.length} questions)
                      </div>
                      <div className="space-y-1.5">
                        {sosResponses.map((s, i) => (
                          <div key={i} className="flex items-start gap-2 text-[10px] py-1 border-b border-border last:border-0">
                            <span className="text-muted-foreground min-w-[140px]">{s.question_text}</span>
                            <span className="text-foreground font-medium flex-1">{s.answer || "—"}</span>
                            {s.gravity_score !== null && (
                              <span className={cn("px-1.5 py-0.5 text-[8px] font-bold border",
                                (s.gravity_score || 0) >= 3 ? "bg-critical/10 text-critical border-critical/30" : "bg-muted text-muted-foreground border-border"
                              )}>{s.gravity_score}pt</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Transcriptions */}
                  {transcriptions.length > 0 && (
                    <div className="border border-border p-3">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                        <Mic className="w-3.5 h-3.5" /> Transcriptions ({transcriptions.length})
                      </div>
                      <div className="space-y-1 max-h-60 overflow-y-auto">
                        {transcriptions.map(t => (
                          <div key={t.id} className="flex gap-2 text-[10px] py-0.5">
                            <span className="text-muted-foreground font-mono text-[9px] min-w-[60px]">{fmtTime(t.created_at)}</span>
                            <span className={cn("font-semibold min-w-[60px]",
                              t.speaker === "operator" ? "text-primary" : "text-warning"
                            )}>{t.speaker === "operator" ? (t.operator_name || "Opérateur") : "Appelant"}</span>
                            <span className="text-foreground">{t.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {calls.length === 0 && sosResponses.length === 0 && (
                    <div className="text-center py-8 text-muted-foreground text-xs">Aucune donnée de la centrale pour cet incident</div>
                  )}
                </div>
              )}

              {/* === TERRAIN === */}
              {tab === "terrain" && (
                <div className="space-y-4">
                  {dispatches.map((d, i) => {
                    const dispTimeline = timeline.filter(t => t.dispatch_id === d.id);
                    const dispAssessments = assessments.filter(a => a.dispatch_id === d.id);
                    return (
                      <div key={d.id} className="border border-border p-3 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                            <Ambulance className="w-3.5 h-3.5" /> Intervention #{i + 1} — {d.unit_callsign}
                          </div>
                          <span className={cn("text-[9px] px-2 py-0.5 font-semibold border",
                            d.status === "completed" ? "bg-success/10 text-success border-success/30" : "bg-warning/10 text-warning border-warning/30"
                          )}>{d.status}</span>
                        </div>

                        {/* Dispatch info grid */}
                        <div className="grid grid-cols-3 gap-2 text-[10px]">
                          <Row2 label="Unité" value={`${d.unit_callsign} (${d.unit_type})`} />
                          <Row2 label="Déployé" value={fmtDate(d.dispatched_at)} />
                          {d.dispatched_by_name && <Row2 label="Dispatché par" value={d.dispatched_by_name} />}
                          {d.arrived_at && <Row2 label="Arrivé sur zone" value={fmtDate(d.arrived_at)} />}
                          {d.completed_at && <Row2 label="Mission terminée" value={fmtDate(d.completed_at)} />}
                          {d.rescuer_name && <Row2 label="Secouriste" value={d.rescuer_name} />}
                          {d.assigned_structure_name && <Row2 label="Structure assignée" value={d.assigned_structure_name} />}
                          {d.hospital_status && <Row2 label="Réponse hôpital" value={d.hospital_status === "accepted" ? "Acceptée" : d.hospital_status === "refused" || d.hospital_status === "rejected" ? "Refusée" : d.hospital_status} className={d.hospital_status === "accepted" ? "text-success font-bold" : (d.hospital_status === "refused" || d.hospital_status === "rejected") ? "text-critical font-bold" : ""} />}
                          {(d.hospital_status === "refused" || d.hospital_status === "rejected") && d.hospital_notes && <Row2 label="Motif du refus" value={d.hospital_notes} className="text-critical" />}
                          {d.hospital_responded_at && <Row2 label="Réponse reçue à" value={fmtDate(d.hospital_responded_at)} />}
                          {d.notes && <Row2 label="Notes" value={d.notes} />}
                          {d.arrived_at && d.dispatched_at && (
                            <Row2 label="Temps de réponse" value={`${Math.round((new Date(d.arrived_at).getTime() - new Date(d.dispatched_at).getTime()) / 60000)} min`} className="text-primary font-bold" />
                          )}
                        </div>

                        {/* Assessments for this dispatch */}
                        {dispAssessments.length > 0 && (
                          <div className="bg-accent/20 border border-border p-2">
                            <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                              <Stethoscope className="w-3 h-3" /> Évaluation médicale
                            </div>
                            {dispAssessments.map(a => (
                              <div key={a.id} className="mb-2 last:mb-0">
                                <div className="flex items-center justify-between mb-1 text-[10px]">
                                  <span className="font-semibold flex items-center gap-1"><User className="w-3 h-3" /> {a.assessed_by_name}</span>
                                  <span className="text-[9px] text-muted-foreground">{fmtDate(a.assessed_at)}</span>
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-[10px]">
                                  <Row2 label="Conscience (AVPU)" value={a.consciousness_level} />
                                  <Row2 label="Respiration" value={a.breathing_status} />
                                  <Row2 label="Pouls" value={a.pulse_status || "N/A"} />
                                  <Row2 label="Score gravité" value={`${a.severity_score}/5`} className={a.severity_score >= 4 ? "text-critical font-bold" : a.severity_score >= 3 ? "text-warning font-bold" : ""} />
                                  <Row2 label="Évacuation" value={a.evacuation_required ? "OUI" : "Non"} className={a.evacuation_required ? "text-critical font-bold" : ""} />
                                  {a.evacuation_reason && <Row2 label="Motif évacuation" value={a.evacuation_reason} />}
                                </div>

                                {/* Vital signs from assessment */}
                                {a.vital_signs && Object.keys(a.vital_signs).length > 0 && (
                                  <div className="grid grid-cols-4 gap-1.5 mt-2">
                                    {a.vital_signs.bloodPressure && <VitalChip label="TA" value={a.vital_signs.bloodPressure} />}
                                    {a.vital_signs.heartRate && <VitalChip label="FC" value={`${a.vital_signs.heartRate} bpm`} />}
                                    {a.vital_signs.spO2 && <VitalChip label="SpO₂" value={`${a.vital_signs.spO2}%`} />}
                                    {a.vital_signs.temperature && <VitalChip label="T°" value={`${a.vital_signs.temperature}°C`} />}
                                    {a.vital_signs.glasgowScore && <VitalChip label="Glasgow" value={`${a.vital_signs.glasgowScore}/15`} />}
                                    {a.vital_signs.respiratoryRate && <VitalChip label="FR" value={`${a.vital_signs.respiratoryRate}/min`} />}
                                  </div>
                                )}

                                {a.injuries_description && <p className="text-[10px] mt-1.5"><span className="text-muted-foreground">Blessures:</span> {a.injuries_description}</p>}
                                {a.initial_actions && <p className="text-[10px] mt-0.5"><span className="text-muted-foreground">Actions initiales:</span> {a.initial_actions}</p>}
                                {a.notes && <p className="text-[10px] mt-0.5"><span className="text-muted-foreground">Notes:</span> {a.notes}</p>}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Timeline events for this dispatch */}
                        {dispTimeline.length > 0 && (
                          <div className="bg-warning/5 border border-warning/20 p-2">
                            <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> Journal de bord ({dispTimeline.length} événements)
                            </div>
                            <div className="space-y-0.5">
                              {dispTimeline.map(t => (
                                <div key={t.id} className="flex items-start gap-2 text-[10px] py-1 border-b border-border/50 last:border-0">
                                  <span className="text-muted-foreground font-mono text-[9px] min-w-[70px]">{fmtTime(t.created_at)}</span>
                                  <span className={cn("px-1 py-0.5 text-[8px] font-bold border min-w-[65px] text-center",
                                    t.event_type === "status_change" ? "bg-primary/10 text-primary border-primary/30" :
                                    t.event_type === "care_action" ? "bg-success/10 text-success border-success/30" :
                                    t.event_type === "vital_update" ? "bg-warning/10 text-warning border-warning/30" :
                                    t.event_type === "patient_handover" ? "bg-critical/10 text-critical border-critical/30" :
                                    "bg-muted text-muted-foreground border-border"
                                  )}>
                                    {t.event_type === "status_change" ? "Statut" :
                                     t.event_type === "care_action" ? "Soin" :
                                     t.event_type === "vital_update" ? "Constantes" :
                                     t.event_type === "patient_handover" ? "Remise" :
                                     t.event_type}
                                  </span>
                                  <div className="flex-1">
                                    <span className="text-foreground font-medium">{t.title}</span>
                                    {t.description && <span className="text-muted-foreground ml-1">— {t.description}</span>}
                                  </div>
                                  <span className="text-primary text-[9px] shrink-0">{t.creator_name}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Field Reports */}
                  {fieldReports.length > 0 && (
                    <div className="border border-border p-3">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                        <ClipboardList className="w-3.5 h-3.5" /> Rapports de terrain ({fieldReports.length})
                      </div>
                      {fieldReports.map(f => (
                        <div key={f.id} className="bg-accent/30 p-2 border border-border mb-2">
                          <div className="flex items-center justify-between text-[10px] mb-1">
                            <span className="font-semibold">{f.reporter_name} — {f.category}</span>
                            <div className="flex items-center gap-2">
                              <span className={cn("px-1.5 py-0.5 text-[8px] font-bold border",
                                f.severity === "high" || f.severity === "critical" ? "bg-critical/10 text-critical border-critical/30" :
                                "bg-muted text-muted-foreground border-border"
                              )}>{f.severity}</span>
                              <span className="text-[9px] text-muted-foreground">{fmtDate(f.created_at)}</span>
                            </div>
                          </div>
                          <p className="text-[10px] text-foreground">{f.description}</p>
                          {f.status && <p className="text-[10px] mt-0.5 text-muted-foreground">Statut: {f.status}</p>}
                        </div>
                      ))}
                    </div>
                  )}

                  {dispatches.length === 0 && (
                    <div className="text-center py-8 text-muted-foreground text-xs">Aucune intervention terrain pour cet incident</div>
                  )}
                </div>
              )}

              {/* === HÔPITAL === */}
              {tab === "hopital" && (
                <div className="space-y-4">
                  {dispatches.filter(d => (d.hospital_data && Object.keys(d.hospital_data).length > 0) || d.hospital_status || d.hospital_notes).map((d) => {
                    const h = d.hospital_data || {};
                    const obs = Array.isArray(h.observations) ? h.observations : [];
                    const treatments = Array.isArray(h.treatments) ? h.treatments : [];
                    const exams = Array.isArray(h.exams) ? h.exams : [];
                    const htimeline = Array.isArray(h.timeline) ? h.timeline : [];
                    return (
                      <div key={d.id} className="border border-border p-3 space-y-3">
                        {/* Header structure + statut */}
                        <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-border">
                          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5" /> {d.assigned_structure_name || "Structure"}
                          </div>
                          <div className="flex items-center gap-2">
                            {h.status && <span className="px-2 py-0.5 text-[9px] bg-primary/10 text-primary border border-primary/30 font-semibold uppercase">{h.status}</span>}
                            {d.hospital_status === "accepted" && <span className="px-2 py-0.5 text-[9px] bg-success/10 text-success border border-success/30 font-semibold">ACCEPTÉ</span>}
                            {d.hospital_status === "refused" && <span className="px-2 py-0.5 text-[9px] bg-critical/10 text-critical border border-critical/30 font-semibold">REFUSÉ</span>}
                            {d.hospital_status === "pending" && <span className="px-2 py-0.5 text-[9px] bg-warning/10 text-warning border border-warning/30 font-semibold">EN ATTENTE</span>}
                          </div>
                        </div>

                        {/* Refus / Réponse hôpital */}
                        {(d.hospital_status === "refused" || d.hospital_notes) && (
                          <div className={cn("p-2 border", d.hospital_status === "refused" ? "border-critical/40 bg-critical/5" : "border-border bg-accent/30")}>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-semibold flex items-center gap-1">
                                {d.hospital_status === "refused" ? <><AlertCircle className="w-3 h-3 text-critical" /> Motif du refus</> : <><MessageSquare className="w-3 h-3" /> Notes hôpital</>}
                              </span>
                              {d.hospital_responded_at && <span className="text-[9px] text-muted-foreground">{fmtDate(d.hospital_responded_at)}</span>}
                            </div>
                            {d.hospital_notes && <p className="text-[10px] text-foreground whitespace-pre-wrap">{d.hospital_notes}</p>}
                          </div>
                        )}

                        {/* Admission + Triage */}
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1 flex items-center gap-1"><Ambulance className="w-3 h-3" /> ADMISSION</div>
                            <div className="space-y-1 text-[10px]">
                              {h.arrivalMode && <Row2 label="Mode" value={h.arrivalMode} />}
                              {h.arrivalState && <Row2 label="État" value={h.arrivalState} className={h.arrivalState === "critique" ? "text-critical font-semibold" : ""} />}
                              {h.admissionService && <Row2 label="Service" value={h.admissionService} />}
                              {h.arrivalTime && <Row2 label="Heure" value={h.arrivalTime} />}
                              {d.admission_recorded_at && <Row2 label="Enregistré" value={fmtDate(d.admission_recorded_at)} />}
                              {!h.arrivalMode && !h.arrivalState && !h.admissionService && <p className="text-muted-foreground italic">—</p>}
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1 flex items-center gap-1"><AlertCircle className="w-3 h-3" /> TRIAGE</div>
                            <div className="space-y-1 text-[10px]">
                              {h.triageLevel && <Row2 label="Niveau" value={h.triageLevel.toUpperCase()} className={h.triageLevel === "rouge" ? "text-critical font-bold" : h.triageLevel === "orange" ? "text-warning font-semibold" : ""} />}
                              {h.symptoms && <Row2 label="Symptômes" value={Array.isArray(h.symptoms) ? h.symptoms.join(", ") : h.symptoms} />}
                              {h.provisionalDiagnosis && <Row2 label="Diagnostic" value={h.provisionalDiagnosis} className="font-semibold" />}
                              {h.triageNotes && <Row2 label="Notes" value={h.triageNotes} />}
                              {!h.triageLevel && <p className="text-muted-foreground italic">—</p>}
                            </div>
                          </div>
                        </div>

                        {/* Vitals complets */}
                        {h.vitals && Object.keys(h.vitals).length > 0 && (
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1 flex items-center gap-1"><Thermometer className="w-3 h-3" /> SIGNES VITAUX</div>
                            <div className="grid grid-cols-4 gap-2">
                              {h.vitals.bloodPressure && <VitalChip label="TA" value={h.vitals.bloodPressure} />}
                              {h.vitals.heartRate && <VitalChip label="FC" value={`${h.vitals.heartRate} bpm`} />}
                              {h.vitals.temperature && <VitalChip label="T°" value={`${h.vitals.temperature}°C`} />}
                              {h.vitals.spO2 && <VitalChip label="SpO₂" value={`${h.vitals.spO2}%`} />}
                              {h.vitals.respiratoryRate && <VitalChip label="FR" value={`${h.vitals.respiratoryRate}/min`} />}
                              {h.vitals.glasgowScore && <VitalChip label="Glasgow" value={`${h.vitals.glasgowScore}/15`} />}
                              {h.vitals.painScore && <VitalChip label="Douleur" value={`${h.vitals.painScore}/10`} />}
                              {h.vitals.weight && <VitalChip label="Poids" value={`${h.vitals.weight} kg`} />}
                            </div>
                          </div>
                        )}

                        {/* Observations */}
                        {obs.length > 0 && (
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1">OBSERVATIONS ({obs.length})</div>
                            <table className="w-full text-[10px]">
                              <thead><tr className="bg-accent/50"><th className="px-2 py-1 text-left">Heure</th><th className="px-2 py-1 text-left">État</th><th className="px-2 py-1 text-left">Note</th></tr></thead>
                              <tbody>
                                {obs.map((o: any, j: number) => (
                                  <tr key={j} className="border-t border-border">
                                    <td className="px-2 py-1 text-muted-foreground font-mono">{o.time || "—"}</td>
                                    <td className="px-2 py-1">{o.status || "—"}</td>
                                    <td className="px-2 py-1">{o.text || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Traitements */}
                        {treatments.length > 0 && (
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1">TRAITEMENTS ({treatments.length})</div>
                            <table className="w-full text-[10px]">
                              <thead><tr className="bg-accent/50"><th className="px-2 py-1 text-left">Heure</th><th className="px-2 py-1 text-left">Traitement</th><th className="px-2 py-1 text-left">Dose</th><th className="px-2 py-1 text-left">Voie</th></tr></thead>
                              <tbody>
                                {treatments.map((t: any, j: number) => (
                                  <tr key={j} className="border-t border-border">
                                    <td className="px-2 py-1 text-muted-foreground font-mono">{t.time || "—"}</td>
                                    <td className="px-2 py-1">{t.label || t.name || "—"}</td>
                                    <td className="px-2 py-1">{t.dose || "—"}</td>
                                    <td className="px-2 py-1">{t.route || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Examens */}
                        {exams.length > 0 && (
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1">EXAMENS ({exams.length})</div>
                            <table className="w-full text-[10px]">
                              <thead><tr className="bg-accent/50"><th className="px-2 py-1 text-left">Examen</th><th className="px-2 py-1 text-left">Statut</th><th className="px-2 py-1 text-left">Résultat</th></tr></thead>
                              <tbody>
                                {exams.map((e: any, j: number) => (
                                  <tr key={j} className="border-t border-border">
                                    <td className="px-2 py-1">{e.label || e.name || "—"}</td>
                                    <td className="px-2 py-1">{e.status || "—"}</td>
                                    <td className="px-2 py-1">{e.result || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Monitoring */}
                        {(h.monitoringNotes || h.status === "monitoring") && (
                          <div className="bg-primary/5 border border-primary/20 p-2">
                            <div className="text-[9px] font-semibold text-primary mb-1 flex items-center gap-1"><Activity className="w-3 h-3" /> MONITORING</div>
                            {h.monitoringNotes && <p className="text-[10px] whitespace-pre-wrap">{h.monitoringNotes}</p>}
                          </div>
                        )}

                        {/* Transfert */}
                        {h.transferInfo && (
                          <div className="bg-warning/5 border border-warning/30 p-2">
                            <div className="text-[9px] font-semibold text-warning mb-1">TRANSFERT</div>
                            <div className="text-[10px] space-y-0.5">
                              {typeof h.transferInfo === "string" ? <p>{h.transferInfo}</p> : (
                                <>
                                  {h.transferInfo.destination && <Row2 label="Destination" value={h.transferInfo.destination} />}
                                  {h.transferInfo.reason && <Row2 label="Motif" value={h.transferInfo.reason} />}
                                  {h.transferInfo.transferredAt && <Row2 label="Date" value={fmtDate(h.transferInfo.transferredAt)} />}
                                </>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Timeline interne hôpital */}
                        {htimeline.length > 0 && (
                          <div>
                            <div className="text-[9px] font-semibold text-muted-foreground mb-1 flex items-center gap-1"><Clock className="w-3 h-3" /> CHRONOLOGIE INTERNE ({htimeline.length})</div>
                            <div className="space-y-0">
                              {htimeline.map((t: any, j: number) => (
                                <div key={j} className="flex items-start gap-2 py-1 border-b border-border/50 text-[10px]">
                                  <span className="text-muted-foreground font-mono shrink-0 w-20">{t.time || t.timestamp || "—"}</span>
                                  <span className="flex-1 text-foreground">{t.action || t.label || "—"}</span>
                                  {t.user && <span className="text-primary text-[9px] shrink-0">{t.user}</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Sortie / Décharge */}
                        {(h.dischargeType || h.dischargedAt) && (
                          <div className="border-l-4 border-l-success border border-border p-2 bg-success/5">
                            <div className="text-[9px] font-semibold text-success mb-1 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> SORTIE PATIENT</div>
                            <div className="grid grid-cols-2 gap-2 text-[10px]">
                              {h.dischargeType && <Row2 label="Type" value={
                                h.dischargeType === "guerison" ? "Guérison" :
                                h.dischargeType === "transfert" ? "Transfert" :
                                h.dischargeType === "deces" ? "Décès" :
                                h.dischargeType === "sortie_contre_avis" ? "Sortie contre avis" :
                                h.dischargeType
                              } className="font-semibold" />}
                              {h.dischargedAt && <Row2 label="Date" value={fmtDate(h.dischargedAt)} />}
                              {h.dischargeNotes && <div className="col-span-2"><Row2 label="Notes" value={h.dischargeNotes} /></div>}
                            </div>
                          </div>
                        )}

                        {/* Notes opérateur sur dispatch */}
                        {d.notes && (
                          <div className="text-[10px] text-muted-foreground italic border-t border-border pt-2">
                            <span className="font-semibold">Note opérateur:</span> {d.notes}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Reports */}
                  {reports.length > 0 && (
                    <div className="border border-border p-3">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5" /> Rapports finaux ({reports.length})
                      </div>
                      {reports.map(r => (
                        <div key={r.id} className="bg-accent/30 p-2 border border-border mb-2">
                          <div className="flex items-center justify-between text-[10px] mb-1">
                            <span className="font-semibold">{r.sent_by_name}{r.structure_name && ` — ${r.structure_name}`}</span>
                            <span className="text-[9px] text-muted-foreground">{fmtDate(r.sent_at)}</span>
                          </div>
                          {r.summary && <p className="text-[10px] text-foreground whitespace-pre-wrap mb-1">{r.summary}</p>}
                          {r.report_data && Object.keys(r.report_data).length > 0 && (
                            <details className="text-[10px] mt-1">
                              <summary className="cursor-pointer text-primary hover:underline">Voir détails du rapport</summary>
                              <pre className="mt-1 p-2 bg-background border border-border text-[9px] overflow-x-auto whitespace-pre-wrap">{JSON.stringify(r.report_data, null, 2)}</pre>
                            </details>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {dispatches.filter(d => (d.hospital_data && Object.keys(d.hospital_data).length > 0) || d.hospital_status || d.hospital_notes).length === 0 && reports.length === 0 && (
                    <div className="text-center py-8 text-muted-foreground text-xs">Aucune donnée hospitalière pour cet incident</div>
                  )}
                </div>
              )}

              {/* === TIMELINE === */}
              {tab === "timeline" && (
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-3 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Chronologie complète ({unifiedTimeline.length} événements)
                  </div>
                  {unifiedTimeline.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground text-xs">Aucun événement</div>
                  ) : (
                    <div className="space-y-0.5">
                      {unifiedTimeline.map((e, i) => (
                        <div key={i} className={cn("flex items-center gap-2 text-[10px] py-1.5 border-l-2 pl-3", phaseColor(e.phase))}>
                          {phaseIcon(e.phase)}
                          <span className="text-muted-foreground font-mono text-[9px] min-w-[130px]">{fmtDate(e.time)}</span>
                          <span className={cn("px-1.5 py-0.5 text-[8px] font-bold border min-w-[55px] text-center",
                            e.phase === "centrale" ? "bg-primary/10 text-primary border-primary/30" :
                            e.phase === "terrain" ? "bg-warning/10 text-warning border-warning/30" :
                            "bg-success/10 text-success border-success/30"
                          )}>{e.phase === "centrale" ? "Central" : e.phase === "terrain" ? "Terrain" : "Hôpital"}</span>
                          <span className="text-foreground font-medium flex-1">{e.label}</span>
                          {e.detail && <span className="text-muted-foreground text-[9px]">{e.detail}</span>}
                          {e.actor && <span className="text-primary text-[9px]">{e.actor}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Helper components ──

function SummaryCard({ icon, title, items }: { icon: React.ReactNode; title: string; items: { label: string; value: string; className?: string }[] }) {
  return (
    <div className="border border-border p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
        {icon} {title}
      </div>
      <div className="space-y-1">
        {items.map((item, i) => (
          <div key={i} className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground">{item.label}</span>
            <span className={cn("text-foreground font-medium", item.className)}>{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Row2({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="flex items-center gap-1 text-[10px]">
      <span className="text-muted-foreground">{label}:</span>
      <span className={cn("text-foreground font-medium", className)}>{value}</span>
    </div>
  );
}

function VitalChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-accent/50 border border-border px-2 py-1 text-center">
      <div className="text-[8px] text-muted-foreground uppercase">{label}</div>
      <div className="text-[11px] font-bold text-foreground">{value}</div>
    </div>
  );
}
