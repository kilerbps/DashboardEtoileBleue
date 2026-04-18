/**
 * HospitalFullDossier — Dossier complet d'intervention hospitalière
 * Affiche toutes les données patient, timeline, évaluations, rapports
 * Avec export PDF
 */

import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  X, Download, Building2, Clock, Heart, Stethoscope, Activity,
  ClipboardList, Thermometer, FileText, User, AlertCircle, CheckCircle,
  Ambulance, Shield, Printer,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface HospitalFullDossierProps {
  dispatchId: string;
  hospitalData: Record<string, any>;
  structureName?: string;
  incidentRef?: string;
  citizenName?: string;
  onClose: () => void;
}

const ARRIVAL_MODE_LABELS: Record<string, string> = {
  ambulance: "Ambulance", SMUR: "Unité SMUR", MOTO: "Moto intervention",
  transport_prive: "Transport perso", AMBULANCE: "Ambulance", PERSONNEL: "Transport perso",
};
const ARRIVAL_STATE_LABELS: Record<string, string> = {
  stable: "Stable", critique: "Critique", inconscient: "Inconscient",
};
const SERVICE_LABELS: Record<string, string> = {
  urgence_generale: "Urgence Générale", trauma: "Traumatologie", pediatrie: "Pédiatrie",
  cardiologie: "Cardiologie", chirurgie: "Chirurgie", maternite: "Maternité", reanimation: "Réanimation",
};
const TRIAGE_COLORS: Record<string, string> = {
  rouge: "bg-critical/10 text-critical border-critical/30",
  orange: "bg-warning/10 text-warning border-warning/30",
  jaune: "bg-yellow-500/10 text-yellow-600 border-yellow-500/30",
  vert: "bg-success/10 text-success border-success/30",
};
const STATUS_LABELS: Record<string, string> = {
  admis: "Patient admis", triage: "Triage en cours", prise_en_charge: "Prise en charge",
  monitoring: "Monitoring", termine: "Terminé",
};

interface TimelineEntry {
  id: string;
  title: string;
  description?: string;
  event_type: string;
  created_at: string;
  created_by: string;
  creator_name?: string;
}

interface Assessment {
  id: string;
  consciousness_level: string;
  breathing_status: string;
  pulse_status: string;
  severity_score: number;
  evacuation_required: boolean;
  injuries_description: string;
  initial_actions: string;
  notes: string;
  vital_signs: any;
  assessed_at: string;
  assessed_by_name?: string;
}

interface Report {
  id: string;
  report_data: any;
  summary: string;
  sent_at: string;
  sent_by_name?: string;
}

export function HospitalFullDossier({ dispatchId, hospitalData, structureName, incidentRef, citizenName, onClose }: HospitalFullDossierProps) {
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const printRef = useRef<HTMLDivElement>(null);

  const data = hospitalData;
  const observations: any[] = Array.isArray(data.observations) ? data.observations : [];
  const treatments: any[] = Array.isArray(data.treatments) ? data.treatments : [];
  const exams: any[] = Array.isArray(data.exams) ? data.exams : [];
  const hospitalTimeline: any[] = Array.isArray(data.timeline) ? data.timeline : [];

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true);

      // Load dispatch_timeline
      const { data: tlData } = await supabase
        .from("dispatch_timeline")
        .select("id, title, description, event_type, created_at, created_by")
        .eq("dispatch_id", dispatchId)
        .order("created_at", { ascending: true });

      // Load assessments
      const { data: assessData } = await supabase
        .from("incident_assessments")
        .select("id, consciousness_level, breathing_status, pulse_status, severity_score, evacuation_required, injuries_description, initial_actions, notes, vital_signs, assessed_at, assessed_by")
        .eq("dispatch_id", dispatchId)
        .order("assessed_at", { ascending: true });

      // Load reports
      const { data: reportData } = await supabase
        .from("hospital_reports")
        .select("id, report_data, summary, sent_at, sent_by")
        .eq("dispatch_id", dispatchId)
        .order("sent_at", { ascending: false });

      // Resolve user names for timeline creators
      const userIds = new Set<string>();
      (tlData || []).forEach(t => userIds.add(t.created_by));
      (assessData || []).forEach(a => userIds.add(a.assessed_by));
      (reportData || []).forEach(r => { if (r.sent_by) userIds.add(r.sent_by); });

      let userMap: Record<string, string> = {};
      if (userIds.size > 0) {
        const { data: users } = await supabase
          .from("users_directory")
          .select("auth_user_id, first_name, last_name, role, matricule")
          .in("auth_user_id", Array.from(userIds));
        if (users) {
          users.forEach(u => {
            userMap[u.auth_user_id!] = `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.matricule || "Inconnu";
          });
        }
      }

      setTimeline((tlData || []).map(t => ({
        ...t,
        creator_name: userMap[t.created_by] || "Système",
      })));

      setAssessments((assessData || []).map(a => ({
        ...a,
        assessed_by_name: userMap[a.assessed_by] || "Inconnu",
      })));

      setReports((reportData || []).map(r => ({
        ...r,
        sent_by_name: r.sent_by ? (userMap[r.sent_by] || "Inconnu") : "Système",
      })));

      setLoading(false);
    };
    loadAll();
  }, [dispatchId]);

  const handleExportPDF = () => {
    if (!printRef.current) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) { toast.error("Popup bloquée — autorisez les popups"); return; }

    const now = new Date().toLocaleString("fr-FR");
    printWindow.document.write(`<!DOCTYPE html><html><head><title>Dossier ${incidentRef || dispatchId}</title>
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; font-size: 11px; color: #1a1a2e; padding: 20px; }
        h1 { font-size: 16px; margin-bottom: 4px; color: #1a1a2e; }
        h2 { font-size: 13px; margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #ddd; color: #333; }
        h3 { font-size: 11px; margin: 10px 0 4px; color: #555; }
        .header { border-bottom: 2px solid #2563eb; padding-bottom: 8px; margin-bottom: 12px; }
        .meta { color: #666; font-size: 10px; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; }
        .label { color: #888; }
        .value { font-weight: 600; }
        .badge { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 600; }
        .badge-red { background: #fee; color: #c00; }
        .badge-orange { background: #fff3e0; color: #e65100; }
        .badge-yellow { background: #fff9c4; color: #f57f17; }
        .badge-green { background: #e8f5e9; color: #2e7d32; }
        .timeline-item { display: flex; gap: 8px; padding: 3px 0; border-bottom: 1px solid #f0f0f0; }
        .timeline-time { color: #888; font-family: monospace; min-width: 50px; }
        .timeline-who { color: #2563eb; font-size: 10px; }
        table { width: 100%; border-collapse: collapse; margin: 4px 0; }
        td, th { padding: 3px 6px; border: 1px solid #e0e0e0; text-align: left; font-size: 10px; }
        th { background: #f5f5f5; font-weight: 600; }
        .footer { margin-top: 20px; padding-top: 8px; border-top: 1px solid #ddd; color: #999; font-size: 9px; text-align: center; }
        @media print { body { padding: 0; } }
      </style></head><body>`);

    printWindow.document.write(`<div class="header">
      <h1>🏥 Dossier d'Intervention Hospitalière</h1>
      <div class="meta">Réf: ${incidentRef || "N/A"} · Patient: ${citizenName || "N/A"} · Structure: ${structureName || "N/A"}</div>
      <div class="meta">Exporté le ${now}</div>
    </div>`);

    // Admission
    printWindow.document.write(`<h2>📋 Admission</h2><div class="grid">`);
    if (data.arrivalMode) printWindow.document.write(`<div><span class="label">Mode d'arrivée:</span> <span class="value">${ARRIVAL_MODE_LABELS[data.arrivalMode] || data.arrivalMode}</span></div>`);
    if (data.arrivalState) printWindow.document.write(`<div><span class="label">État:</span> <span class="value">${ARRIVAL_STATE_LABELS[data.arrivalState] || data.arrivalState}</span></div>`);
    if (data.admissionService) printWindow.document.write(`<div><span class="label">Service:</span> <span class="value">${SERVICE_LABELS[data.admissionService] || data.admissionService}</span></div>`);
    if (data.arrivalTime) printWindow.document.write(`<div><span class="label">Heure:</span> <span class="value">${data.arrivalTime}</span></div>`);
    if (data.status) printWindow.document.write(`<div><span class="label">Statut:</span> <span class="value">${STATUS_LABELS[data.status] || data.status}</span></div>`);
    printWindow.document.write(`</div>`);

    // Triage
    if (data.triageLevel || data.symptoms || data.provisionalDiagnosis) {
      printWindow.document.write(`<h2>🔬 Triage</h2><div class="grid">`);
      if (data.triageLevel) {
        const badgeClass = data.triageLevel === "rouge" ? "badge-red" : data.triageLevel === "orange" ? "badge-orange" : data.triageLevel === "jaune" ? "badge-yellow" : "badge-green";
        printWindow.document.write(`<div><span class="label">Niveau:</span> <span class="badge ${badgeClass}">${data.triageLevel.toUpperCase()}</span></div>`);
      }
      if (data.symptoms) printWindow.document.write(`<div><span class="label">Symptômes:</span> <span class="value">${Array.isArray(data.symptoms) ? data.symptoms.join(", ") : data.symptoms}</span></div>`);
      if (data.provisionalDiagnosis) printWindow.document.write(`<div><span class="label">Diagnostic provisoire:</span> <span class="value">${data.provisionalDiagnosis}</span></div>`);
      if (data.triageNotes) printWindow.document.write(`<div><span class="label">Notes:</span> ${data.triageNotes}</div>`);
      printWindow.document.write(`</div>`);
    }

    // Vitals
    if (data.vitals) {
      printWindow.document.write(`<h2>❤️ Signes Vitaux</h2><div class="grid">`);
      const v = data.vitals;
      if (v.bloodPressure) printWindow.document.write(`<div><span class="label">TA:</span> <span class="value">${v.bloodPressure}</span></div>`);
      if (v.heartRate) printWindow.document.write(`<div><span class="label">FC:</span> <span class="value">${v.heartRate} bpm</span></div>`);
      if (v.temperature) printWindow.document.write(`<div><span class="label">T°:</span> <span class="value">${v.temperature}°C</span></div>`);
      if (v.spO2) printWindow.document.write(`<div><span class="label">SpO₂:</span> <span class="value">${v.spO2}%</span></div>`);
      if (v.respiratoryRate) printWindow.document.write(`<div><span class="label">FR:</span> <span class="value">${v.respiratoryRate}/min</span></div>`);
      if (v.glasgowScore) printWindow.document.write(`<div><span class="label">Glasgow:</span> <span class="value">${v.glasgowScore}/15</span></div>`);
      if (v.painScore) printWindow.document.write(`<div><span class="label">Douleur:</span> <span class="value">${v.painScore}/10</span></div>`);
      if (v.weight) printWindow.document.write(`<div><span class="label">Poids:</span> <span class="value">${v.weight} kg</span></div>`);
      printWindow.document.write(`</div>`);
    }

    // Assessments (terrain)
    if (assessments.length > 0) {
      printWindow.document.write(`<h2>🩺 Évaluations Terrain</h2>`);
      assessments.forEach(a => {
        printWindow.document.write(`<h3>${new Date(a.assessed_at).toLocaleString("fr-FR")} — par ${a.assessed_by_name}</h3>`);
        printWindow.document.write(`<div class="grid">`);
        printWindow.document.write(`<div><span class="label">Conscience:</span> <span class="value">${a.consciousness_level}</span></div>`);
        printWindow.document.write(`<div><span class="label">Respiration:</span> <span class="value">${a.breathing_status}</span></div>`);
        if (a.pulse_status) printWindow.document.write(`<div><span class="label">Pouls:</span> <span class="value">${a.pulse_status}</span></div>`);
        printWindow.document.write(`<div><span class="label">Gravité:</span> <span class="value">${a.severity_score}/5</span></div>`);
        printWindow.document.write(`<div><span class="label">Évacuation:</span> <span class="value">${a.evacuation_required ? "Oui" : "Non"}</span></div>`);
        if (a.injuries_description) printWindow.document.write(`<div><span class="label">Blessures:</span> ${a.injuries_description}</div>`);
        if (a.initial_actions) printWindow.document.write(`<div><span class="label">Actions initiales:</span> ${a.initial_actions}</div>`);
        if (a.notes) printWindow.document.write(`<div><span class="label">Notes:</span> ${a.notes}</div>`);
        printWindow.document.write(`</div>`);
      });
    }

    // Observations / Treatments / Exams
    if (observations.length > 0 || treatments.length > 0 || exams.length > 0) {
      printWindow.document.write(`<h2>💊 Prise en Charge</h2>`);
      if (observations.length > 0) {
        printWindow.document.write(`<h3>Observations</h3><table><tr><th>Heure</th><th>État</th><th>Note</th></tr>`);
        observations.forEach(o => printWindow.document.write(`<tr><td>${o.time || "—"}</td><td>${o.status || "—"}</td><td>${o.text || "—"}</td></tr>`));
        printWindow.document.write(`</table>`);
      }
      if (treatments.length > 0) {
        printWindow.document.write(`<h3>Traitements</h3><table><tr><th>Heure</th><th>Traitement</th><th>Dose</th><th>Voie</th></tr>`);
        treatments.forEach(t => printWindow.document.write(`<tr><td>${t.time || "—"}</td><td>${t.label || t.name || "—"}</td><td>${t.dose || "—"}</td><td>${t.route || "—"}</td></tr>`));
        printWindow.document.write(`</table>`);
      }
      if (exams.length > 0) {
        printWindow.document.write(`<h3>Examens</h3><table><tr><th>Examen</th><th>Statut</th><th>Résultat</th></tr>`);
        exams.forEach(e => printWindow.document.write(`<tr><td>${e.label || "—"}</td><td>${e.status || "—"}</td><td>${e.result || "—"}</td></tr>`));
        printWindow.document.write(`</table>`);
      }
    }

    // Full timeline (dispatch_timeline + hospital_data.timeline merged)
    const allEvents = [
      ...timeline.map(t => ({
        time: new Date(t.created_at).toLocaleString("fr-FR"),
        action: t.title + (t.description ? ` — ${t.description}` : ""),
        who: t.creator_name || "",
        type: t.event_type,
      })),
      ...hospitalTimeline.map(t => ({
        time: t.time || "—",
        action: t.action || "",
        who: t.user || "Hôpital",
        type: t.type || "note",
      })),
    ];

    if (allEvents.length > 0) {
      printWindow.document.write(`<h2>📜 Chronologie Complète (${allEvents.length} événements)</h2>`);
      allEvents.forEach(e => {
        printWindow.document.write(`<div class="timeline-item"><span class="timeline-time">${e.time}</span><span>${e.action}</span><span class="timeline-who">${e.who}</span></div>`);
      });
    }

    // Discharge
    if (data.dischargeType) {
      const dtLabels: Record<string, string> = { guerison: "Guérison", transfert: "Transfert", deces: "Décès", sortie_contre_avis: "Sortie contre avis" };
      printWindow.document.write(`<h2>🚪 Sortie Patient</h2><div class="grid">`);
      printWindow.document.write(`<div><span class="label">Type:</span> <span class="value">${dtLabels[data.dischargeType] || data.dischargeType}</span></div>`);
      if (data.dischargeNotes) printWindow.document.write(`<div><span class="label">Notes:</span> ${data.dischargeNotes}</div>`);
      if (data.dischargedAt) printWindow.document.write(`<div><span class="label">Date:</span> <span class="value">${new Date(data.dischargedAt).toLocaleString("fr-FR")}</span></div>`);
      printWindow.document.write(`</div>`);
    }

    // Reports
    if (reports.length > 0) {
      printWindow.document.write(`<h2>📄 Rapports Envoyés</h2>`);
      reports.forEach(r => {
        printWindow.document.write(`<h3>${new Date(r.sent_at).toLocaleString("fr-FR")} — par ${r.sent_by_name}</h3>`);
        if (r.summary) printWindow.document.write(`<p>${r.summary}</p>`);
      });
    }

    printWindow.document.write(`<div class="footer">Dossier généré automatiquement par PABX Étoile Bleue · ${now}</div>`);
    printWindow.document.write(`</body></html>`);
    printWindow.document.close();
    setTimeout(() => printWindow.print(), 500);
  };

  return (
    <div className="fixed inset-0 z-[100] bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-primary/5">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            <div>
              <h2 className="text-sm font-bold text-foreground">Dossier Patient Complet</h2>
              <p className="text-[10px] text-muted-foreground">
                {citizenName && <span className="font-medium text-foreground">{citizenName}</span>}
                {structureName && <span> · {structureName}</span>}
                {incidentRef && <span> · Réf: {incidentRef}</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleExportPDF} className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
              <Printer className="w-3.5 h-3.5" /> Exporter PDF
            </button>
            <button onClick={onClose} className="p-1.5 hover:bg-accent transition-colors">
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4" ref={printRef}>
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Activity className="w-5 h-5 text-primary animate-spin mr-2" />
              <span className="text-sm text-muted-foreground">Chargement du dossier...</span>
            </div>
          ) : (
            <>
              {/* Status Banner */}
              {data.status && (
                <div className={cn("flex items-center gap-2 px-4 py-2 border",
                  data.status === "termine" ? "bg-success/10 border-success/30" : "bg-primary/10 border-primary/30"
                )}>
                  <Stethoscope className="w-4 h-4" />
                  <span className="text-sm font-semibold">{STATUS_LABELS[data.status] || data.status}</span>
                  {data.dischargeType && (
                    <span className="ml-auto text-xs px-2 py-0.5 bg-card border border-border">
                      Sortie: {data.dischargeType === "guerison" ? "Guérison" : data.dischargeType === "transfert" ? "Transfert" : data.dischargeType === "deces" ? "Décès" : data.dischargeType}
                    </span>
                  )}
                </div>
              )}

              {/* Admission + Triage Grid */}
              <div className="grid grid-cols-2 gap-4">
                {/* Admission */}
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <Ambulance className="w-3.5 h-3.5" /> Admission
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {data.arrivalMode && <Row label="Mode" value={ARRIVAL_MODE_LABELS[data.arrivalMode] || data.arrivalMode} />}
                    {data.arrivalState && <Row label="État" value={ARRIVAL_STATE_LABELS[data.arrivalState] || data.arrivalState}
                      className={data.arrivalState === "critique" ? "text-critical font-semibold" : data.arrivalState === "inconscient" ? "text-warning font-semibold" : "text-success"} />}
                    {data.admissionService && <Row label="Service" value={SERVICE_LABELS[data.admissionService] || data.admissionService} />}
                    {data.arrivalTime && <Row label="Heure" value={data.arrivalTime} />}
                    {!data.arrivalMode && !data.arrivalState && <p className="text-muted-foreground italic text-[10px]">En attente des données d'admission</p>}
                  </div>
                </div>

                {/* Triage */}
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> Triage
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {data.triageLevel && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Niveau:</span>
                        <span className={cn("px-2 py-0.5 font-bold border text-[10px]", TRIAGE_COLORS[data.triageLevel] || "bg-muted text-muted-foreground border-border")}>{data.triageLevel.toUpperCase()}</span>
                      </div>
                    )}
                    {data.symptoms && <Row label="Symptômes" value={Array.isArray(data.symptoms) ? data.symptoms.join(", ") : data.symptoms} />}
                    {data.provisionalDiagnosis && <Row label="Diagnostic" value={data.provisionalDiagnosis} className="font-semibold" />}
                    {data.triageNotes && <Row label="Notes" value={data.triageNotes} />}
                    {!data.triageLevel && <p className="text-muted-foreground italic text-[10px]">Triage non encore effectué</p>}
                  </div>
                </div>
              </div>

              {/* Vitals */}
              {data.vitals && (
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <Thermometer className="w-3.5 h-3.5" /> Signes Vitaux
                  </div>
                  <div className="grid grid-cols-4 gap-3">
                    {data.vitals.bloodPressure && <VitalCard label="TA" value={data.vitals.bloodPressure} unit="" />}
                    {data.vitals.heartRate && <VitalCard label="FC" value={data.vitals.heartRate} unit="bpm" />}
                    {data.vitals.temperature && <VitalCard label="T°" value={data.vitals.temperature} unit="°C" />}
                    {data.vitals.spO2 && <VitalCard label="SpO₂" value={data.vitals.spO2} unit="%" />}
                    {data.vitals.respiratoryRate && <VitalCard label="FR" value={data.vitals.respiratoryRate} unit="/min" />}
                    {data.vitals.glasgowScore && <VitalCard label="Glasgow" value={data.vitals.glasgowScore} unit="/15" />}
                    {data.vitals.painScore && <VitalCard label="Douleur" value={data.vitals.painScore} unit="/10" />}
                    {data.vitals.weight && <VitalCard label="Poids" value={data.vitals.weight} unit="kg" />}
                  </div>
                </div>
              )}

              {/* Terrain Assessments */}
              {assessments.length > 0 && (
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5" /> Évaluations Terrain ({assessments.length})
                  </div>
                  <div className="space-y-3">
                    {assessments.map(a => (
                      <div key={a.id} className="bg-accent/30 p-2 border border-border">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-semibold text-foreground flex items-center gap-1">
                            <User className="w-3 h-3" /> {a.assessed_by_name}
                          </span>
                          <span className="text-[9px] text-muted-foreground">{new Date(a.assessed_at).toLocaleString("fr-FR")}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[10px]">
                          <Row label="Conscience" value={a.consciousness_level} />
                          <Row label="Respiration" value={a.breathing_status} />
                          <Row label="Pouls" value={a.pulse_status || "N/A"} />
                          <Row label="Gravité" value={`${a.severity_score}/5`} />
                          <Row label="Évacuation" value={a.evacuation_required ? "Oui" : "Non"} className={a.evacuation_required ? "text-critical font-semibold" : ""} />
                        </div>
                        {a.injuries_description && <p className="text-[10px] text-foreground mt-1"><span className="text-muted-foreground">Blessures:</span> {a.injuries_description}</p>}
                        {a.initial_actions && <p className="text-[10px] text-foreground mt-0.5"><span className="text-muted-foreground">Actions:</span> {a.initial_actions}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* PEC: Observations, Treatments, Exams */}
              {(observations.length > 0 || treatments.length > 0 || exams.length > 0) && (
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <Activity className="w-3.5 h-3.5" /> Prise en Charge
                  </div>

                  {observations.length > 0 && (
                    <div className="mb-3">
                      <div className="text-[10px] font-semibold text-foreground mb-1">Observations ({observations.length})</div>
                      <table className="w-full text-[10px]">
                        <thead><tr className="bg-accent"><th className="px-2 py-1 text-left">Heure</th><th className="px-2 py-1 text-left">État</th><th className="px-2 py-1 text-left">Note</th></tr></thead>
                        <tbody>
                          {observations.map((o, i) => (
                            <tr key={i} className="border-t border-border">
                              <td className="px-2 py-1 text-muted-foreground font-mono">{o.time || "—"}</td>
                              <td className="px-2 py-1">{o.status || "—"}</td>
                              <td className="px-2 py-1">{o.text || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {treatments.length > 0 && (
                    <div className="mb-3">
                      <div className="text-[10px] font-semibold text-foreground mb-1">Traitements ({treatments.length})</div>
                      <table className="w-full text-[10px]">
                        <thead><tr className="bg-accent"><th className="px-2 py-1 text-left">Heure</th><th className="px-2 py-1 text-left">Traitement</th><th className="px-2 py-1 text-left">Dose</th><th className="px-2 py-1 text-left">Voie</th></tr></thead>
                        <tbody>
                          {treatments.map((t, i) => (
                            <tr key={i} className="border-t border-border">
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

                  {exams.length > 0 && (
                    <div>
                      <div className="text-[10px] font-semibold text-foreground mb-1">Examens ({exams.length})</div>
                      <table className="w-full text-[10px]">
                        <thead><tr className="bg-accent"><th className="px-2 py-1 text-left">Examen</th><th className="px-2 py-1 text-left">Statut</th><th className="px-2 py-1 text-left">Résultat</th></tr></thead>
                        <tbody>
                          {exams.map((e, i) => (
                            <tr key={i} className="border-t border-border">
                              <td className="px-2 py-1">{e.label || "—"}</td>
                              <td className="px-2 py-1"><span className={cn("w-2 h-2 rounded-full inline-block mr-1", e.status === "done" ? "bg-success" : "bg-warning")} />{e.status || "—"}</td>
                              <td className="px-2 py-1">{e.result || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Full Timeline */}
              {(timeline.length > 0 || hospitalTimeline.length > 0) && (
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Chronologie Complète ({timeline.length + hospitalTimeline.length} événements)
                  </div>
                  <div className="space-y-0">
                    {timeline.map(t => (
                      <div key={t.id} className="flex items-start gap-2 py-1.5 border-b border-border/50 text-[10px]">
                        <span className="text-muted-foreground font-mono shrink-0 w-32">{new Date(t.created_at).toLocaleString("fr-FR")}</span>
                        <div className={cn("w-2 h-2 rounded-full mt-1 shrink-0",
                          t.event_type === "status" ? "bg-primary" :
                          t.event_type === "care_action" ? "bg-success" :
                          t.event_type === "alert" ? "bg-critical" : "bg-muted-foreground"
                        )} />
                        <div className="flex-1">
                          <span className="text-foreground font-medium">{t.title}</span>
                          {t.description && <span className="text-muted-foreground ml-1">— {t.description}</span>}
                        </div>
                        <span className="text-primary text-[9px] shrink-0">{t.creator_name}</span>
                      </div>
                    ))}
                    {hospitalTimeline.map((t, i) => (
                      <div key={`ht-${i}`} className="flex items-start gap-2 py-1.5 border-b border-border/50 text-[10px]">
                        <span className="text-muted-foreground font-mono shrink-0 w-32">{t.time || "—"}</span>
                        <div className={cn("w-2 h-2 rounded-full mt-1 shrink-0",
                          t.type === "alert" ? "bg-critical" :
                          t.type === "medication" ? "bg-primary" :
                          t.type === "test" ? "bg-warning" : "bg-muted-foreground"
                        )} />
                        <div className="flex-1">
                          <span className="text-foreground">{t.action}</span>
                        </div>
                        {t.user && <span className="text-primary text-[9px] shrink-0">{t.user}</span>}
                      </div>
                    ))}
                    {timeline.length === 0 && hospitalTimeline.length === 0 && (
                      <p className="text-muted-foreground text-[10px] italic py-2">Aucun événement enregistré</p>
                    )}
                  </div>
                </div>
              )}

              {/* Discharge */}
              {data.dischargeType && (
                <div className="border border-border border-l-4 border-l-success p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5 text-success" /> Sortie Patient
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <Row label="Type" value={data.dischargeType === "guerison" ? "Guérison" : data.dischargeType === "transfert" ? "Transfert" : data.dischargeType === "deces" ? "Décès" : data.dischargeType} />
                    {data.dischargeNotes && <Row label="Notes" value={data.dischargeNotes} />}
                    {data.dischargedAt && <Row label="Date" value={new Date(data.dischargedAt).toLocaleString("fr-FR")} />}
                  </div>
                </div>
              )}

              {/* Hospital Reports */}
              {reports.length > 0 && (
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Rapports Hospitaliers ({reports.length})
                  </div>
                  <div className="space-y-2">
                    {reports.map(r => (
                      <div key={r.id} className="bg-accent/30 p-2 border border-border">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-semibold text-foreground flex items-center gap-1">
                            <User className="w-3 h-3" /> {r.sent_by_name}
                          </span>
                          <span className="text-muted-foreground">{new Date(r.sent_at).toLocaleString("fr-FR")}</span>
                        </div>
                        {r.summary && <p className="text-[10px] text-foreground mt-1">{r.summary}</p>}
                        {r.report_data?.finalDiagnosis && (
                          <p className="text-[10px] mt-1"><span className="text-muted-foreground">Diagnostic final:</span> <span className="font-semibold">{r.report_data.finalDiagnosis}</span></p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="flex items-start gap-1.5">
      <span className="text-muted-foreground shrink-0">{label}:</span>
      <span className={cn("text-foreground", className)}>{value}</span>
    </div>
  );
}

function VitalCard({ label, value, unit }: { label: string; value: string | number; unit: string }) {
  return (
    <div className="bg-accent/50 px-3 py-2 text-center border border-border">
      <div className="text-[9px] text-muted-foreground uppercase">{label}</div>
      <div className="text-sm font-bold text-foreground">{value}<span className="text-[9px] text-muted-foreground ml-0.5">{unit}</span></div>
    </div>
  );
}
