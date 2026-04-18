/**
 * CallHistoryModule — Historique des appels enrichi avec vue détaillée
 * Tableau paginé + panneau de détail (SOS, dispatches, transferts, localisation)
 */

import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useHealthZoneLookup } from "@/hooks/useZones";
import {
  Phone, PhoneIncoming, PhoneOutgoing, PhoneMissed,
  Play, Pause, Clock, FileText, ChevronLeft, ChevronRight,
  Search, Loader2, MapPin, Users, ArrowRightLeft, X,
  MessageSquare, AlertTriangle, CheckCircle2, XCircle,
  Timer, Mic, Check
} from "lucide-react";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/ui/info-tip";
import { CopyableCoordinates } from "./CopyableCoordinates";
import { SOSGravityScore, calculateGravityScore } from "./SOSGravityScore";
import { useSOSQuestions } from "@/hooks/useSOSQuestions";

// ─── Types ──────────────────────────────────────────────────────────────────

interface CallRecord {
  id: string;
  channel_name: string;
  caller_name: string | null;
  caller_phone: string | null;
  call_type: string;
  status: string;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  has_video: boolean | null;
  incident_id: string | null;
  operator_id: string | null;
  notes: string | null;
  caller_lat: number | null;
  caller_lng: number | null;
  ended_by: string | null;
  commune: string | null;
  ville: string | null;
  province: string | null;
}

interface CallDetailData {
  incident: any | null;
  sosResponses: any[];
  dispatches: any[];
  transfers: any[];
  recordings: any[];
  transcriptions: any[];
}

// ─── Constants ──────────────────────────────────────────────────────────────

const PAGE_SIZE = 25;

const statusConfig: Record<string, { label: string; color: string; icon: typeof Phone }> = {
  completed: { label: "Réussi", color: "text-success", icon: Phone },
  active: { label: "En cours", color: "text-primary", icon: Phone },
  ringing: { label: "Sonnerie", color: "text-warning", icon: Phone },
  missed: { label: "Manqué", color: "text-critical", icon: PhoneMissed },
  failed: { label: "Échoué", color: "text-critical", icon: PhoneMissed },
};

const typeConfig: Record<string, { label: string; icon: typeof Phone }> = {
  incoming: { label: "Entrant", icon: PhoneIncoming },
  outgoing: { label: "Sortant", icon: PhoneOutgoing },
  internal: { label: "Interne", icon: Phone },
};

/** Labels accessibles pour les priorités */
const PRIORITY_LABELS: Record<string, { label: string; description: string; color: string }> = {
  critical: { label: "Urgence vitale", description: "Risque immédiat pour la vie — Intervention immédiate requise", color: "bg-critical/10 text-critical" },
  high: { label: "Priorité élevée", description: "Situation grave — Intervention rapide requise", color: "bg-warning/10 text-warning" },
  medium: { label: "Priorité normale", description: "Situation à surveiller — Pas de danger immédiat", color: "bg-primary/10 text-primary" },
  low: { label: "Faible priorité", description: "Non urgent — Traitement planifié", color: "bg-muted text-muted-foreground" },
};

/** Labels accessibles pour les types d'incident */
const INCIDENT_TYPE_LABELS: Record<string, string> = {
  urgence_medicale: "Urgence médicale",
  accident: "Accident de la route",
  incendie: "Incendie",
  agression: "Agression",
  vol: "Vol / Cambriolage",
  infrastructure: "Danger infrastructure",
  environnement: "Risque environnemental",
  medical: "Urgence médicale",
  fire: "Incendie",
  accident_route: "Accident de la route",
  violence: "Violence / Agression",
  catastrophe: "Catastrophe naturelle",
  autre: "Autre signalement",
};

function getPriorityInfo(priority: string) {
  return PRIORITY_LABELS[priority] || { label: priority, description: "", color: "bg-muted text-muted-foreground" };
}

function getIncidentTypeLabel(type: string): string {
  return INCIDENT_TYPE_LABELS[type] || type.replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase());
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  return `${m}min ${s}s`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit", month: "2-digit", year: "2-digit",
    hour: "2-digit", minute: "2-digit",
  });
}

function getWaitTime(call: CallRecord): number | null {
  if (!call.answered_at) {
    // Not answered — wait time = total time before end or now
    const end = call.ended_at ? new Date(call.ended_at).getTime() : Date.now();
    return Math.floor((end - new Date(call.started_at).getTime()) / 1000);
  }
  return Math.floor((new Date(call.answered_at).getTime() - new Date(call.started_at).getTime()) / 1000);
}

function getEndedByLabel(endedBy: string | null): string {
  switch (endedBy) {
    case "operator": return "Raccroché par l'opérateur";
    case "remote_hangup": return "Raccroché par le citoyen";
    case "citizen_hangup": return "Raccroché par le citoyen";
    case "timeout": return "Expiration automatique";
    case "system": return "Fin système";
    default: return endedBy || "—";
  }
}

// ─── Detail Panel ───────────────────────────────────────────────────────────

function CallDetailPanel({
  call,
  onClose,
}: {
  call: CallRecord;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<CallDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioRef, setAudioRef] = useState<HTMLAudioElement | null>(null);
  const [transcSearch, setTranscSearch] = useState("");
  const [transcExpanded, setTranscExpanded] = useState(false);
  const { data: sosQuestions = [] } = useSOSQuestions();
  const { getHealthZone } = useHealthZoneLookup();

  useEffect(() => {
    const fetchDetails = async () => {
      setLoading(true);

      // Charger toutes les données en parallèle (lazy loading au clic)
      const [incidentRes, sosRes, dispatchRes, transferRes, recRes, transcRes] = await Promise.allSettled([
        // Incident par reference = channel_name
        supabase.from("incidents").select("*").eq("reference", call.channel_name).maybeSingle(),
        // SOS responses par incident_id (si connu) ou via incident
        call.incident_id
          ? supabase.from("sos_responses").select("*").eq("incident_id", call.incident_id).order("created_at")
          : Promise.resolve({ data: [] }),
        // Dispatches + unit info
        call.incident_id
          ? supabase.from("dispatches").select("*, units(callsign, type)").eq("incident_id", call.incident_id).order("dispatched_at")
          : Promise.resolve({ data: [] }),
        // Transferts par channel_name
        supabase.from("call_transfers").select("*").eq("channel_name", call.channel_name).order("created_at"),
        // Enregistrements
        supabase.from("call_recordings").select("*").eq("call_id", call.id),
        // Transcriptions
        supabase.from("call_transcriptions").select("*").eq("call_id", call.channel_name).order("timestamp_ms"),
      ]);

      const incident = incidentRes.status === "fulfilled" ? (incidentRes.value as any)?.data : null;

      // Si pas d'incident_id direct mais incident trouvé, chercher SOS + dispatches
      let sosData = sosRes.status === "fulfilled" ? ((sosRes.value as any)?.data || []) : [];
      let dispatchData = dispatchRes.status === "fulfilled" ? ((dispatchRes.value as any)?.data || []) : [];

      if (incident && !call.incident_id) {
        const [sos2, disp2] = await Promise.allSettled([
          supabase.from("sos_responses").select("*").eq("incident_id", incident.id).order("created_at"),
          supabase.from("dispatches").select("*, units(callsign, type)").eq("incident_id", incident.id).order("dispatched_at"),
        ]);
        sosData = sos2.status === "fulfilled" ? ((sos2.value as any)?.data || []) : [];
        dispatchData = disp2.status === "fulfilled" ? ((disp2.value as any)?.data || []) : [];
      }

      setDetail({
        incident,
        sosResponses: sosData,
        dispatches: dispatchData,
        transfers: transferRes.status === "fulfilled" ? ((transferRes.value as any)?.data || []) : [],
        recordings: recRes.status === "fulfilled" ? ((recRes.value as any)?.data || []) : [],
        transcriptions: transcRes.status === "fulfilled" ? ((transcRes.value as any)?.data || []) : [],
      });
      setLoading(false);
    };
    fetchDetails();
  }, [call]);

  const handlePlayRecording = (recId: string, fileUrl: string) => {
    if (playingId === recId) {
      audioRef?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef) audioRef.pause();
    const audio = new Audio(fileUrl);
    audio.onended = () => setPlayingId(null);
    audio.play();
    setAudioRef(audio);
    setPlayingId(recId);
  };

  const status = statusConfig[call.status] || statusConfig.missed;
  const type = typeConfig[call.call_type] || typeConfig.incoming;
  const waitTime = getWaitTime(call);
  const duration = call.duration_seconds
    || (call.answered_at && call.ended_at
      ? Math.floor((new Date(call.ended_at).getTime() - new Date(call.answered_at).getTime()) / 1000)
      : null);

  return (
    <div className="h-full flex flex-col bg-card border-l border-border">
      {/* Header */}
      <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-2">
          <type.icon className="w-4 h-4 text-primary" />
          <div>
            <h3 className="text-xs font-semibold text-foreground">{call.caller_name || "Inconnu"}</h3>
            {call.caller_phone && <p className="text-[9px] text-muted-foreground font-mono">{call.caller_phone}</p>}
          </div>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-accent transition-colors">
          <X className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {loading ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
          </div>
        ) : (
          <>
            {/* ─── Statut & Timing ─── */}
            <section className="space-y-1.5">
              <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Statut</h4>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-muted/50 rounded p-2">
                  <div className="text-[9px] text-muted-foreground">Statut</div>
                  <div className={cn("text-[11px] font-medium flex items-center gap-1", status.color)}>
                    {call.status === "completed" ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                    {status.label}
                  </div>
                </div>
                <div className="bg-muted/50 rounded p-2">
                  <div className="text-[9px] text-muted-foreground">Type</div>
                  <div className="text-[11px] font-medium text-foreground">{type.label}</div>
                </div>
                <div className="bg-muted/50 rounded p-2">
                  <div className="text-[9px] text-muted-foreground flex items-center gap-1">
                    <Timer className="w-2.5 h-2.5" /> Attente
                  </div>
                  <div className="text-[11px] font-medium text-foreground">{formatDuration(waitTime)}</div>
                </div>
                <div className="bg-muted/50 rounded p-2">
                  <div className="text-[9px] text-muted-foreground flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5" /> Conversation
                  </div>
                  <div className="text-[11px] font-medium text-foreground">{formatDuration(duration)}</div>
                </div>
              </div>
              <div className="bg-muted/50 rounded p-2">
                <div className="text-[9px] text-muted-foreground">Début</div>
                <div className="text-[11px] text-foreground">{formatDateTime(call.started_at)}</div>
              </div>
              {call.ended_by && (
                <div className="bg-muted/50 rounded p-2">
                  <div className="text-[9px] text-muted-foreground">Fin de l'appel</div>
                  <div className="text-[11px] text-foreground">{getEndedByLabel(call.ended_by)}</div>
                </div>
              )}
            </section>

            {/* ─── Localisation ─── */}
            {(call.caller_lat && call.caller_lng) && (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Localisation
                </h4>
                <div className="bg-muted/50 rounded p-2 space-y-1">
                  <div className="text-[10px] font-mono">
                    <CopyableCoordinates lat={call.caller_lat} lng={call.caller_lng} precision={6} className="text-[10px]" />
                  </div>
                  {(call.commune || call.ville) && (
                    <div className="text-[10px] text-muted-foreground">
                      {[call.commune, call.ville, call.province].filter(Boolean).join(", ")}
                    </div>
                  )}
                  {/* Zone de santé */}
                  {(() => {
                    const hz = getHealthZone(call.caller_lat!, call.caller_lng!);
                    if (!hz) return null;
                    return (
                      <div className="text-[9px] text-success mt-0.5">
                        🏥 ZS : {hz.zone_sante} · {hz.population.toLocaleString("fr-FR")} hab. · {hz.nb_aires_sante} AS · {hz.nb_ess} ESS
                      </div>
                    );
                  })()}
                </div>
              </section>
            )}

            {/* ─── Incident associé ─── */}
            {detail?.incident && (() => {
              const pi = getPriorityInfo(detail.incident.priority);
              return (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Incident
                </h4>
                <div className="bg-muted/50 rounded p-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-foreground">{detail.incident.title}</span>
                    <span className={cn("text-[8px] px-1.5 py-0.5 rounded font-medium", pi.color)} title={pi.description}>
                      {pi.label}
                    </span>
                  </div>
                  <div className="text-[9px] text-muted-foreground">
                    Réf : {detail.incident.reference} · {getIncidentTypeLabel(detail.incident.type)} · {detail.incident.status === "new" ? "Nouveau" : detail.incident.status === "in_progress" ? "En cours" : detail.incident.status === "resolved" ? "Résolu" : detail.incident.status === "ended" ? "Terminé" : detail.incident.status}
                  </div>
                  {detail.incident.description && (
                    <div className="text-[9px] text-foreground mt-1">{detail.incident.description}</div>
                  )}
                  {detail.incident.notes && (
                    <div className="text-[9px] text-muted-foreground mt-1 italic">Notes : {detail.incident.notes}</div>
                  )}
                </div>
              </section>
              );
            })()}

            {/* ─── Réponses SOS avec score de gravité ─── */}
            {detail?.sosResponses && detail.sosResponses.length > 0 && (() => {
              const dbGravity = detail.sosResponses.find((r: any) => r.gravity_score > 0);
              const score = dbGravity ? dbGravity.gravity_score : calculateGravityScore(detail.sosResponses, sosQuestions);
              return (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <MessageSquare className="w-3 h-3" /> Questionnaire SOS ({detail.sosResponses.length})
                  <SOSGravityScore score={score} size="sm" />
                </h4>
                <div className="space-y-1">
                  {detail.sosResponses.map((r: any) => {
                    const question = sosQuestions.find((q: any) => q.question_key === r.question_key);
                    const option = question?.options?.find((o: any) => o.label === r.answer);
                    return (
                    <div key={r.id} className="bg-muted/50 rounded p-2">
                      <div className="text-[9px] text-muted-foreground">{r.question_text}</div>
                      <div className="text-[10px] font-medium text-foreground mt-0.5 flex items-center gap-1.5">
                        {r.answer ? (
                          <>
                            <Check className="w-2.5 h-2.5 text-success" />
                            {r.answer}
                            {option?.weight > 0 && <span className="text-[8px] text-warning">+{option.weight}</span>}
                          </>
                        ) : (
                          <span className="italic text-muted-foreground">Non répondu</span>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </section>
              );
            })()}

            {/* ─── Dispatches (Unités affectées) ─── */}
            {detail?.dispatches && detail.dispatches.length > 0 && (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <Users className="w-3 h-3" /> Unités affectées ({detail.dispatches.length})
                </h4>
                <div className="space-y-1">
                  {detail.dispatches.map((d: any) => (
                    <div key={d.id} className="bg-muted/50 rounded p-2 flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-medium text-foreground">
                          {d.units?.callsign || "Unité inconnue"}
                        </div>
                        <div className="text-[9px] text-muted-foreground">
                          {d.units?.type || "—"} · {d.status}
                        </div>
                      </div>
                      <div className="text-[9px] text-muted-foreground text-right">
                        <div>Déployé : {formatTime(d.dispatched_at)}</div>
                        {d.arrived_at && <div>Arrivé : {formatTime(d.arrived_at)}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ─── Transferts ─── */}
            {detail?.transfers && detail.transfers.length > 0 && (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <ArrowRightLeft className="w-3 h-3" /> Transferts ({detail.transfers.length})
                </h4>
                <div className="space-y-1">
                  {detail.transfers.map((t: any) => (
                    <div key={t.id} className="bg-muted/50 rounded p-2">
                      <div className="text-[10px] text-foreground">
                        <span className="font-mono text-[9px]">{t.from_operator_id?.slice(0, 8)}</span>
                        <span className="mx-1 text-muted-foreground">→</span>
                        <span className="font-mono text-[9px]">{t.to_operator_id?.slice(0, 8)}</span>
                      </div>
                      <div className="text-[9px] text-muted-foreground flex items-center gap-2">
                        <span>{t.status}</span>
                        <span>{formatDateTime(t.created_at)}</span>
                      </div>
                      {t.transfer_notes && (
                        <div className="text-[9px] text-muted-foreground mt-0.5 italic">{t.transfer_notes}</div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ─── Enregistrements ─── */}
            {detail?.recordings && detail.recordings.length > 0 && (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <Mic className="w-3 h-3" /> Enregistrements ({detail.recordings.length})
                </h4>
                <div className="space-y-1">
                  {detail.recordings.map((r: any) => (
                    <div key={r.id} className="bg-muted/50 rounded p-2 flex items-center justify-between">
                      <div className="text-[10px] text-foreground">
                        {formatDuration(r.duration_seconds)} · {r.file_type}
                      </div>
                      <button
                        onClick={() => handlePlayRecording(r.id, r.file_url)}
                        className={cn("p-1 rounded transition-colors",
                          playingId === r.id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                        )}
                      >
                        {playingId === r.id ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ─── Transcriptions enrichies ─── */}
            {detail?.transcriptions && detail.transcriptions.length > 0 && (() => {

              const filtered = transcSearch
                ? detail.transcriptions.filter((t: any) =>
                    t.content?.toLowerCase().includes(transcSearch.toLowerCase()) ||
                    t.operator_name?.toLowerCase().includes(transcSearch.toLowerCase())
                  )
                : detail.transcriptions;

              const displayed = transcExpanded ? filtered : filtered.slice(0, 20);

              const handleTranscExport = () => {
                const content = detail.transcriptions
                  .map((t: any) => {
                    const name = t.operator_name || (t.speaker === "operator" ? "Opérateur" : "Appelant");
                    const time = new Date(t.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                    const lang = t.language ? ` [${t.language}]` : "";
                    return `[${time}]${lang} [${name}] ${t.content}`;
                  })
                  .join("\n");
                const blob = new Blob(
                  [`Transcription — ${call.caller_name || "Inconnu"} — ${call.channel_name}\n${"=".repeat(50)}\n\n${content}`],
                  { type: "text/plain" }
                );
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `transcription-${call.channel_name}-${Date.now()}.txt`;
                a.click();
                URL.revokeObjectURL(url);
              };

              return (
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <FileText className="w-3 h-3" /> Transcription ({detail.transcriptions.length} segments)
                  </h4>
                  <button onClick={handleTranscExport}
                    className="flex items-center gap-0.5 text-[8px] text-muted-foreground hover:text-foreground transition-colors"
                    title="Exporter la transcription">
                    <FileText className="w-2.5 h-2.5" /> .txt
                  </button>
                </div>

                {/* Recherche dans les transcriptions */}
                {detail.transcriptions.length > 5 && (
                  <div className="relative">
                    <Search className="absolute left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 text-muted-foreground" />
                    <input type="text" placeholder="Rechercher dans la transcription..."
                      value={transcSearch} onChange={e => setTranscSearch(e.target.value)}
                      className="w-full pl-6 pr-2 py-1 text-[9px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary rounded" />
                  </div>
                )}

                <div className={cn("space-y-1 overflow-y-auto", transcExpanded ? "max-h-[500px]" : "max-h-96")}>
                  {displayed.map((t: any) => {
                    const speakerName = t.operator_name || (t.speaker === "operator" ? "Opérateur" : "Appelant");
                    const time = new Date(t.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                    return (
                    <div key={t.id} className="bg-muted/50 rounded px-2 py-1.5 flex gap-2">
                      <div className={cn("w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5",
                        t.speaker === "operator" ? "bg-primary/10" : "bg-warning/10"
                      )}>
                        {t.speaker === "operator"
                          ? <Mic className={cn("w-2 h-2 text-primary")} />
                          : <Phone className={cn("w-2 h-2 text-warning")} />
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className={cn("text-[8px] font-semibold uppercase tracking-wider",
                            t.speaker === "operator" ? "text-primary" : "text-warning"
                          )}>
                            {speakerName}
                          </span>
                          <span className="text-[7px] text-muted-foreground font-mono">{time}</span>
                          {t.language && (
                            <span className="text-[7px] text-muted-foreground/60 italic">{t.language}</span>
                          )}
                        </div>
                        <p className="text-[10px] text-foreground leading-relaxed">{t.content}</p>
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* Bouton voir tout / réduire */}
                {filtered.length > 20 && (
                  <button onClick={() => setTranscExpanded(!transcExpanded)}
                    className="w-full text-center text-[8px] text-primary hover:text-primary/80 py-1 transition-colors">
                    {transcExpanded ? "▲ Réduire" : `▼ Voir tout (${filtered.length} segments)`}
                  </button>
                )}

                {transcSearch && filtered.length === 0 && (
                  <p className="text-[9px] text-muted-foreground text-center py-2 italic">
                    Aucun segment ne correspond à "{transcSearch}"
                  </p>
                )}
              </section>
              );
            })()}

            {/* ─── Notes ─── */}
            {call.notes && (
              <section className="space-y-1.5">
                <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Notes</h4>
                <div className="bg-muted/50 rounded p-2 text-[10px] text-foreground">{call.notes}</div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─── Main Module ────────────────────────────────────────────────────────────

export function CallHistoryModule() {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "completed" | "missed" | "outgoing">("all");
  const [selectedCall, setSelectedCall] = useState<CallRecord | null>(null);

  const fetchCalls = useCallback(async () => {
    setLoading(true);

    let query = supabase
      .from("call_history")
      .select("*", { count: "exact" })
      .order("started_at", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

    if (filter === "completed") query = query.eq("status", "completed");
    if (filter === "missed") query = query.in("status", ["missed", "failed"]);
    if (filter === "outgoing") query = query.eq("call_type", "outgoing");
    if (search) {
      query = query.or(`caller_name.ilike.%${search}%,caller_phone.ilike.%${search}%,channel_name.ilike.%${search}%`);
    }

    const { data, count } = await query;
    setCalls((data as CallRecord[]) || []);
    setTotal(count || 0);
    setLoading(false);
  }, [page, filter, search]);

  useEffect(() => { fetchCalls(); }, [fetchCalls]);

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="h-full flex">
      {/* Table principale */}
      <div className={cn("flex flex-col transition-all", selectedCall ? "w-1/2" : "w-full")}>
        {/* Header */}
        <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-xs font-semibold text-foreground">Historique des Appels</h2>
              <InfoTip content="Historique complet. Cliquez sur un appel pour voir les détails." side="bottom" />
            </div>
            <p className="text-[9px] text-muted-foreground mt-0.5">{total} appels au total</p>
          </div>
          <div className="flex items-center gap-1.5">
            {(["all", "completed", "missed", "outgoing"] as const).map(f => (
              <button key={f} onClick={() => { setFilter(f); setPage(0); }}
                className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors rounded",
                  filter === f
                    ? (f === "missed" ? "bg-red-500/10 text-red-500" : f === "completed" ? "bg-green-500/10 text-green-500" : f === "outgoing" ? "bg-yellow-500/10 text-yellow-500" : "bg-primary/10 text-primary")
                    : "text-muted-foreground hover:text-foreground"
                )}>
                {f === "all" ? "Tous" : f === "completed" ? "Réussis" : f === "missed" ? "Manqués" : "Sortants"}
              </button>
            ))}
          </div>
        </div>

        {/* Search */}
        <div className="px-3 py-1.5 border-b border-border flex-shrink-0">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
            <input type="text" placeholder="Rechercher par nom, téléphone ou référence..."
              value={search} onChange={e => { setSearch(e.target.value); setPage(0); }}
              className="w-full pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary rounded" />
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center h-32">
              <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
            </div>
          ) : calls.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-[10px] text-muted-foreground">
              Aucun appel trouvé
            </div>
          ) : (
            <table className="w-full text-[10px]">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="border-b border-border text-muted-foreground">
                  <th className="text-left px-3 py-1.5 font-medium">Type</th>
                  <th className="text-left px-3 py-1.5 font-medium">Appelant</th>
                  <th className="text-left px-3 py-1.5 font-medium">Date</th>
                  <th className="text-left px-3 py-1.5 font-medium">Attente</th>
                  <th className="text-left px-3 py-1.5 font-medium">Durée</th>
                  <th className="text-left px-3 py-1.5 font-medium">Statut</th>
                </tr>
              </thead>
              <tbody>
                {calls.map(call => {
                  const type = typeConfig[call.call_type] || typeConfig.incoming;
                  const st = statusConfig[call.status] || statusConfig.missed;
                  const StatusIcon = st.icon;
                  const TypeIcon = type.icon;
                  const waitTime = getWaitTime(call);
                  const duration = call.duration_seconds
                    || (call.answered_at && call.ended_at
                      ? Math.floor((new Date(call.ended_at).getTime() - new Date(call.answered_at).getTime()) / 1000)
                      : null);
                  const isSelected = selectedCall?.id === call.id;

                  return (
                    <tr key={call.id}
                      onClick={() => setSelectedCall(isSelected ? null : call)}
                      className={cn(
                        "border-b border-border/50 transition-colors cursor-pointer",
                        isSelected ? "bg-primary/5" : "hover:bg-accent/30"
                      )}>
                      <td className="px-3 py-2">
                        <TypeIcon className={cn("w-3 h-3",
                          call.call_type === "incoming" ? "text-primary" :
                          call.call_type === "outgoing" ? "text-yellow-500" : "text-muted-foreground"
                        )} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-foreground">{call.caller_name || "Inconnu"}</div>
                        {call.caller_phone && <div className="text-[9px] text-muted-foreground font-mono">{call.caller_phone}</div>}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        <div>{formatDate(call.started_at)}</div>
                        <div className="font-mono text-[9px]">{formatTime(call.started_at)}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span className="text-muted-foreground">{formatDuration(waitTime)}</span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5 text-muted-foreground" />
                          <span className="text-foreground">{formatDuration(duration)}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn("flex items-center gap-1 font-medium", st.color)}>
                          <StatusIcon className="w-2.5 h-2.5" />
                          {st.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-3 py-1.5 border-t border-border flex-shrink-0">
            <span className="text-[9px] text-muted-foreground">
              Page {page + 1} / {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
                className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors">
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}
                className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors">
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detail Panel */}
      {selectedCall && (
        <div className="w-1/2 border-l border-border">
          <CallDetailPanel call={selectedCall} onClose={() => setSelectedCall(null)} />
        </div>
      )}
    </div>
  );
}
