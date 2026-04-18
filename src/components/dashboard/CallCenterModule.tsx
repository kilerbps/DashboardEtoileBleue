/**
 * ============================================================================
 * CallCenterModule — Centre d'Appels avec filtrage géographique,
 * questionnaire SOS, historique par opérateur
 * ============================================================================
 */

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { type SOSCall, type Unit } from "@/types/models";
import { supabase } from "@/integrations/supabase/client";
import { Phone, Video, Mic, Clock, AlertTriangle, User, PhoneOff, PhoneIncoming, Circle, Square, Play, Download, Headphones, MapPin, Filter, ChevronDown, MessageCircleQuestion, Check, X as XIcon, Users, Navigation, ShieldBan, Ban, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { CallDetailPanel } from "./CallDetailPanel";
import { CallQueuePanel } from "./CallQueuePanel";
import { type QueueEntry, type QueueStats } from "@/hooks/useCallQueue";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { useCallHistory, useCallRecordings, useSOSResponses, useIncidents } from "@/hooks/useSupabaseData";
import { useAuth } from "@/contexts/AuthContext";
import { BlacklistPanel } from "./BlacklistPanel";
import { useBlockedUsers } from "@/hooks/useBlacklist";

// ─── Communes de Kinshasa ───────────────────────────────────────────────────
const KINSHASA_COMMUNES = [
  "Bandalungwa", "Barumbu", "Bumbu", "Gombe", "Kalamu", "Kasa-Vubu",
  "Kimbanseke", "Kinshasa", "Kintambo", "Kisenso", "Lemba", "Limete",
  "Lingwala", "Makala", "Maluku", "Masina", "Matete", "Mont-Ngafula",
  "Ndjili", "Ngaba", "Ngaliema", "Ngiri-Ngiri", "Nsele", "Selembao",
];

interface CallCenterModuleProps {
  calls: SOSCall[];
  units: Unit[];
  onSelectCall: (call: SOSCall) => void;
  activeCall?: SOSCall | null;
  onPickUp?: (call: SOSCall) => void;
  onHangUp?: (callId: string) => void;
  isOperatorOnCall?: boolean;
  onOpenOperators?: () => void;
  activeLines?: import("@/hooks/useMultiCall").CallLine[];
  onOpenIntervention?: (incidentReference: string) => void;
  queueEntries?: QueueEntry[];
  queueStats?: QueueStats;
  operatorId?: string | null;
  onCallCitizen?: (citizenAuthUserId: string, citizenName: string, citizenPhone: string, incidentId?: string) => void;
}

function timeSince(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}min`;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("fr-CD", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

// ─── SOS Questionnaire Sub-Component ────────────────────────────────────────

function SOSQuestionnaireSection({ incidentId }: { incidentId: string | null }) {
  const { data: responses = [] } = useSOSResponses(incidentId);

  if (!incidentId || responses.length === 0) return null;

  return (
    <div className="mt-2 border border-border rounded p-2">
      <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
        <MessageCircleQuestion className="w-2.5 h-2.5" /> Questionnaire SOS
      </div>
      <div className="space-y-1">
        {responses.map(r => (
          <div key={r.id} className="flex items-start gap-2">
            <div className={cn("w-3.5 h-3.5 flex items-center justify-center flex-shrink-0 mt-0.5 rounded-full",
              r.answer ? "bg-success/10" : "bg-muted"
            )}>
              {r.answer ? <Check className="w-2 h-2 text-success" /> : <XIcon className="w-2 h-2 text-muted-foreground" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[9px] text-muted-foreground">{r.question_text}</div>
              <div className={cn("text-[10px] font-medium", r.answer ? "text-foreground" : "text-muted-foreground italic")}>
                {r.answer || "Non répondu"}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Geographic Filter ──────────────────────────────────────────────────────

function GeoFilter({ commune, onCommuneChange }: { commune: string; onCommuneChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={cn(
          "flex items-center gap-1 text-[9px] px-2 py-0.5 font-medium transition-colors rounded",
          commune ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
        )}
      >
        <MapPin className="w-2.5 h-2.5" />
        {commune || "Commune"}
        <ChevronDown className="w-2 h-2" />
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 z-30 bg-card border border-border shadow-lg rounded max-h-48 overflow-y-auto w-40">
          <button
            onClick={() => { onCommuneChange(""); setOpen(false); }}
            className="w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent text-muted-foreground"
          >
            Toutes les communes
          </button>
          {KINSHASA_COMMUNES.map(c => (
            <button
              key={c}
              onClick={() => { onCommuneChange(c); setOpen(false); }}
              className={cn("w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent",
                commune === c ? "bg-primary/10 text-primary" : "text-foreground"
              )}
            >
              {c}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main Module ────────────────────────────────────────────────────────────

export function CallCenterModule({
  calls, units, onSelectCall,
  activeCall, onPickUp, onHangUp,
  isOperatorOnCall, onOpenOperators, activeLines = [], onOpenIntervention,
  queueEntries = [], queueStats, operatorId, onCallCitizen,
}: CallCenterModuleProps) {
  const { operator } = useAuth();
  const [selectedCallId, setSelectedCallId] = useState<string | null>(activeCall?.id || null);
  const [activeRecordings, setActiveRecordings] = useState<Set<string>>(new Set());
  const [recordingTimers, setRecordingTimers] = useState<Record<string, number>>({});
  const [showRecordingsPanel, setShowRecordingsPanel] = useState(false);
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [communeFilter, setCommuneFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"active" | "to_treat" | "history" | "declasse">("active");
  const [showBlacklist, setShowBlacklist] = useState(false);
  const { data: blockedUsers = [] } = useBlockedUsers();

  const { data: callHistory = [] } = useCallHistory();
  const { data: callRecordings = [] } = useCallRecordings();
  const { data: incidents = [] } = useIncidents();

  // ─── Reverse geocode fallback for generic addresses ───────────────────
  const geocodedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const toGeocode = incidents.filter(
      i => i.location_address?.startsWith("Commune de") &&
        i.location_lat && i.location_lng &&
        !geocodedRef.current.has(i.id)
    );
    toGeocode.forEach(inc => {
      geocodedRef.current.add(inc.id);
      supabase.functions.invoke("reverse-geocode", {
        body: { incident_id: inc.id, lat: inc.location_lat, lng: inc.location_lng },
      }).catch(err => console.warn("reverse-geocode failed:", err));
    });
  }, [incidents]);

  // Find incident ID for a given call reference
  const getIncidentId = (callRef: string) => {
    const incident = incidents.find(i => i.reference === callRef);
    return incident?.id ?? null;
  };

  // Incidents à traiter : conversation terminée mais incident pas encore résolu
  const toTreatIncidents = useMemo(() => {
    return incidents.filter(i => ["in_progress", "dispatched", "pending", "en_route", "arrived", "investigating", "en_route_hospital", "arrived_hospital"].includes(i.status));
  }, [incidents]);

  // Incidents historiques (résolus/archivés)
  const historyIncidents = useMemo(() => {
    return incidents.filter(i => ["resolved", "archived", "ended"].includes(i.status));
  }, [incidents]);

  // Incidents déclassés (canulars/fausses alertes)
  const declassedIncidents = useMemo(() => {
    return incidents.filter(i => i.status === "declasse");
  }, [incidents]);

  // Filter calls by commune (using incident location)
  const filteredCalls = useMemo(() => {
    if (!communeFilter) return calls;
    return calls.filter(call => {
      const incident = incidents.find(i => i.reference === call.id);
      return incident?.commune?.toLowerCase() === communeFilter.toLowerCase() ||
        incident?.location_address?.toLowerCase().includes(communeFilter.toLowerCase());
    });
  }, [calls, communeFilter, incidents]);

  const pendingCalls = filteredCalls.filter(c => c.status === "pending");
  const triagedCalls = filteredCalls.filter(c => c.status === "triaged");
  // Resolve selectedCall from legacy calls OR from incidents
  const selectedCall = useMemo(() => {
    const legacyMatch = calls.find(c => c.id === selectedCallId);
    if (legacyMatch) return legacyMatch;
    if (!selectedCallId) return null;
    // Try to build from incident
    const incident = incidents.find(i => i.reference === selectedCallId);
    if (incident) {
      return {
        id: incident.reference,
        citizenName: incident.caller_name || "Inconnu",
        citizenAge: 0,
        phone: incident.caller_phone || "",
        lat: incident.caller_realtime_lat || incident.location_lat || 0,
        lng: incident.caller_realtime_lng || incident.location_lng || 0,
        type: "audio" as const,
        timestamp: new Date(incident.created_at),
        bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0,
        status: incident.status === "new" ? "pending" as const : "on_scene" as const,
      };
    }
    return null;
  }, [selectedCallId, calls, incidents]);

  const handlePickUp = (call: SOSCall) => {
    setSelectedCallId(call.id);
    if (onPickUp) onPickUp(call);
  };

  const handleStartRecording = (callId: string) => {
    setActiveRecordings(prev => new Set(prev).add(callId));
    const interval = setInterval(() => {
      setRecordingTimers(prev => ({ ...prev, [callId]: (prev[callId] || 0) + 1 }));
    }, 1000);
    (window as any)[`rec_${callId}`] = interval;
  };

  const handleStopRecording = (callId: string) => {
    setActiveRecordings(prev => { const n = new Set(prev); n.delete(callId); return n; });
    clearInterval((window as any)[`rec_${callId}`]);
    setRecordingTimers(prev => { const n = { ...prev }; delete n[callId]; return n; });
  };

  // ─── Déclasser / Reprendre un incident ────────────────────────────────
  const handleDeclasser = async (incidentId: string) => {
    const incident = incidents.find(i => i.id === incidentId);
    if (!incident) return;
    const previousStatus = incident.status || "new";
    const existingNotes = incident.notes || "";
    const tag = ` [DÉCLASSÉ — Canular/Fausse alerte][prev_status:${previousStatus}]`;
    const { error } = await supabase
      .from("incidents")
      .update({ status: "declasse" as any, notes: existingNotes + tag, updated_at: new Date().toISOString() })
      .eq("id", incidentId);
    if (error) { toast.error("Erreur lors du déclassement"); return; }
    await supabase.from("call_queue").update({ status: "abandoned", abandoned_at: new Date().toISOString() }).eq("channel_name", incident.reference).in("status", ["waiting", "assigned", "answered"]);
    toast.success("Alerte déclassée comme canular");
  };

  const handleReprendre = async (incidentId: string) => {
    const incident = incidents.find(i => i.id === incidentId);
    const notes = incident?.notes || "";
    // Extract previous status from notes tag
    const match = notes.match(/\[prev_status:(\w+)\]/);
    const restoredStatus = match?.[1] || "new";
    // Clean declasse tags from notes
    const cleanedNotes = notes.replace(/\s*\[DÉCLASSÉ — Canular\/Fausse alerte\]\[prev_status:\w+\]/g, "");
    const { error } = await supabase
      .from("incidents")
      .update({ status: restoredStatus as any, notes: cleanedNotes, updated_at: new Date().toISOString() })
      .eq("id", incidentId);
    if (error) { toast.error("Erreur lors de la reprise"); return; }
    // Re-enqueue in call_queue if status is actionable
    if (["new", "pending", "in_progress"].includes(restoredStatus) && incident) {
      await supabase.from("call_queue").upsert({
        incident_id: incidentId,
        channel_name: incident.reference,
        caller_name: incident.caller_name,
        caller_phone: incident.caller_phone,
        priority: incident.priority || "medium",
        category: incident.type,
        caller_lat: incident.location_lat,
        caller_lng: incident.location_lng,
        status: "waiting",
        notes: cleanedNotes,
      }, { onConflict: "channel_name" });
    }
    toast.success("Alerte reprise — statut restauré : " + restoredStatus);
  };

  const completedCalls = callHistory.filter(c => c.status === "completed" || c.status === "missed" || c.status === "failed");
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Find recording for a given call
  const getRecordingForCall = (callId: string) => {
    return callRecordings.find(r => r.call_id === callId);
  };

  const handlePlayRecording = (callId: string, fileUrl: string) => {
    if (playingAudioId === callId) {
      audioPlayerRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    const audio = new Audio(fileUrl);
    audio.onended = () => setPlayingAudioId(null);
    audio.play().catch(() => {});
    audioPlayerRef.current = audio;
    setPlayingAudioId(callId);
  };

  return (
    <div className="h-full">
      <ResizablePanelGroup direction="horizontal">
        <ResizablePanel defaultSize={65} minSize={40}>
          <div className="h-full flex flex-col min-w-0">
            {/* Header */}
            <div className="p-3 border-b border-border">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs font-semibold text-foreground">Centre d'Appels & Triage</h2>
                    <InfoTip content="Le Centre d'Appels reçoit les signaux SOS des citoyens. Le triage consiste à évaluer la gravité et la priorité de chaque appel pour orienter vers le type d'unité approprié." side="bottom" />
                  </div>
                  <p className="text-[9px] text-muted-foreground mt-0.5">Signaux de détresse entrants</p>
                </div>
                <div className="flex items-center gap-1.5">
                  {/* Operator team button */}
                  {onOpenOperators && (
                    <button onClick={onOpenOperators}
                      className="flex items-center gap-1 text-[9px] px-2 py-0.5 font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors rounded">
                      <Users className="w-2.5 h-2.5" /> Équipe
                    </button>
                  )}
                  {activeCall && (
                    <span className="flex items-center gap-1 text-[9px] px-2 py-0.5 bg-success/10 text-success font-medium rounded">
                      <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                      Appel actif
                    </span>
                  )}
                  <GeoFilter commune={communeFilter} onCommuneChange={setCommuneFilter} />
                  <button onClick={() => { setShowHistoryPanel(true); setShowRecordingsPanel(false); }}
                    className={cn("flex items-center gap-1 text-[9px] px-2 py-0.5 font-medium transition-colors rounded",
                      showHistoryPanel ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                    )}>
                    <Clock className="w-2.5 h-2.5" /> Historique ({completedCalls.length})
                  </button>
                  <button onClick={() => { setShowRecordingsPanel(true); setShowHistoryPanel(false); }}
                    className={cn("flex items-center gap-1 text-[9px] px-2 py-0.5 font-medium transition-colors rounded",
                      showRecordingsPanel ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                    )}>
                    <Headphones className="w-2.5 h-2.5" /> REC ({callRecordings.length})
                  </button>
                  <button onClick={() => setShowBlacklist(true)}
                    className="flex items-center gap-1 text-[9px] px-2 py-0.5 font-medium text-critical hover:bg-critical/10 transition-colors rounded">
                    <ShieldBan className="w-2.5 h-2.5" /> Liste noire ({blockedUsers.filter(b => b.is_active && new Date(b.expires_at) > new Date()).length})
                  </button>
                  <span className="flex items-center gap-1 text-[9px] px-2 py-0.5 bg-critical/10 text-critical font-medium rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-critical animate-sos-blink" />
                    {pendingCalls.length} en attente
                  </span>
                </div>
              </div>
              {communeFilter && (
                <div className="mt-1.5 flex items-center gap-1.5 text-[9px]">
                  <Filter className="w-2.5 h-2.5 text-primary" />
                  <span className="text-primary font-medium">Filtre : {communeFilter}</span>
                  <button onClick={() => setCommuneFilter("")} className="text-muted-foreground hover:text-foreground">
                    <XIcon className="w-2.5 h-2.5" />
                  </button>
                </div>
              )}
              {/* Status filter tabs */}
              <div className="mt-2 flex items-center gap-1 border-t border-border pt-2">
                {([
                  { key: "active" as const, label: "En attente", count: pendingCalls.length },
                  { key: "to_treat" as const, label: "À traiter", count: toTreatIncidents.length },
                  { key: "history" as const, label: "Historique", count: historyIncidents.length },
                  { key: "declasse" as const, label: "Déclassés", count: declassedIncidents.length },
                ]).map(tab => (
                  <button key={tab.key}
                    onClick={() => { setStatusFilter(tab.key); setShowHistoryPanel(false); setShowRecordingsPanel(false); }}
                    className={cn("flex items-center gap-1 text-[9px] px-2.5 py-1 font-medium rounded transition-colors",
                      statusFilter === tab.key ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                    )}>
                    {tab.label}
                    <span className={cn("text-[8px] px-1 py-0.5 rounded-full font-bold",
                      statusFilter === tab.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                    )}>{tab.count}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* File d'attente intelligente */}
            <div className="px-2.5 pt-2">
              <CallQueuePanel
                queue={queueEntries.filter(q => q.status === "waiting")}
                stats={queueStats ?? { totalWaiting: 0, criticalWaiting: 0, highWaiting: 0, mediumWaiting: 0, lowWaiting: 0, avgWaitSeconds: 0, longestWaitSeconds: 0, totalAssigned: 0 }}
                myAssignedCalls={operatorId ? queueEntries.filter(q => q.assigned_operator_id === operatorId && q.status === "assigned") : []}
                onPickUpFromQueue={(entry) => {
                  const queueCall: SOSCall = {
                    id: entry.channel_name,
                    citizenName: entry.caller_name || "Appelant",
                    citizenAge: 0,
                    phone: entry.caller_phone || "",
                    lat: entry.caller_lat || 0,
                    lng: entry.caller_lng || 0,
                    type: "audio",
                    timestamp: new Date(entry.created_at),
                    bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0,
                    status: "pending",
                  };
                  if (onPickUp) onPickUp(queueCall);
                }}
                onSelectQueueEntry={(entry) => {
                  setSelectedCallId(entry.channel_name);
                }}
              />
            </div>

            {/* Recordings panel */}
            {showRecordingsPanel ? (
              <div className="flex-1 overflow-y-auto p-2.5">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Enregistrements</div>
                  <button onClick={() => setShowRecordingsPanel(false)} className="text-[9px] text-muted-foreground hover:text-foreground">Fermer</button>
                </div>
                <div className="space-y-1.5">
                  {callRecordings.map(rec => (
                    <div key={rec.id} className="border border-border p-2.5 rounded">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-medium text-foreground font-mono">{rec.id.slice(0, 8)}</span>
                        <span className="text-[9px] text-muted-foreground">{rec.duration_seconds ? formatDuration(rec.duration_seconds) : "--"}</span>
                      </div>
                      <div className="text-[9px] text-muted-foreground mb-1">
                        {rec.file_type} · {formatDate(rec.created_at)}
                        {rec.file_size_bytes ? ` · ${(rec.file_size_bytes / 1024).toFixed(0)} KB` : ""}
                      </div>
                      <div className="flex items-center gap-2">
                        {rec.file_url && (
                          <>
                            <button
                              onClick={() => handlePlayRecording(rec.id, rec.file_url)}
                              className={cn("flex items-center gap-1 text-[9px] transition-colors",
                                playingAudioId === rec.id ? "text-primary font-medium" : "text-primary hover:text-primary/80"
                              )}
                            >
                              {playingAudioId === rec.id ? <Square className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                              {playingAudioId === rec.id ? "Arrêter" : "Écouter"}
                            </button>
                            <a href={rec.file_url} target="_blank" rel="noopener" className="flex items-center gap-1 text-[9px] text-muted-foreground hover:text-foreground">
                              <Download className="w-2.5 h-2.5" /> Télécharger
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  {callRecordings.length === 0 && (
                    <p className="text-[9px] text-muted-foreground text-center py-4">Aucun enregistrement</p>
                  )}
                </div>
              </div>
            ) : showHistoryPanel ? (
              <div className="flex-1 overflow-y-auto p-2.5">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Historique des appels</div>
                  <button onClick={() => setShowHistoryPanel(false)} className="text-[9px] text-muted-foreground hover:text-foreground">Fermer</button>
                </div>
                <div className="space-y-1.5">
                  {completedCalls.map(call => {
                    const recording = getRecordingForCall(call.id);
                    const isPlaying = playingAudioId === call.id;
                    return (
                    <div key={call.id} className="border border-border p-2.5 rounded">
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-1.5">
                          <span className={cn("w-1.5 h-1.5 rounded-full",
                            call.status === "completed" ? "bg-success" : call.status === "missed" ? "bg-critical" : "bg-warning"
                          )} />
                          <span className="text-[10px] font-medium text-foreground">{call.caller_name || "Inconnu"}</span>
                          <span className={cn("text-[8px] uppercase px-1 py-0.5 rounded font-bold",
                            call.status === "completed" ? "bg-success/10 text-success" :
                            call.status === "missed" ? "bg-critical/10 text-critical" : "bg-warning/10 text-warning"
                          )}>
                            {call.status === "completed" ? "Réussi" : call.status === "missed" ? "Manqué" : "Échoué"}
                          </span>
                        </div>
                        <span className="text-[9px] text-muted-foreground">{formatDate(call.started_at)}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                        <span className="font-mono">{call.caller_phone || "--"}</span>
                        <span>·</span>
                        <span>{call.call_type === "incoming" ? "Entrant" : call.call_type === "outgoing" ? "Sortant" : "Interne"}</span>
                        <span>·</span>
                        <span className={call.status === "completed" && call.duration_seconds ? "text-foreground font-medium" : ""}>
                          {call.duration_seconds ? formatDuration(call.duration_seconds) : call.status === "missed" ? "Non répondu" : "--"}
                        </span>
                        {call.commune && <span className="text-primary">📍 {call.commune}</span>}
                        {call.has_video && <span className="text-primary">📹</span>}
                      </div>
                      {recording && recording.file_url && (
                        <div className="flex items-center gap-2 mt-1.5">
                          <button
                            onClick={() => handlePlayRecording(call.id, recording.file_url)}
                            className={cn("flex items-center gap-1 text-[9px] px-2 py-0.5 rounded transition-colors",
                              isPlaying ? "bg-primary/20 text-primary" : "bg-accent text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {isPlaying ? <Square className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                            {isPlaying ? "Arrêter" : "Écouter"}
                          </button>
                          <a href={recording.file_url} target="_blank" rel="noopener"
                            className="flex items-center gap-1 text-[9px] text-muted-foreground hover:text-foreground">
                            <Download className="w-2.5 h-2.5" /> Télécharger
                          </a>
                          {recording.duration_seconds && (
                            <span className="text-[8px] text-muted-foreground">{formatDuration(recording.duration_seconds)}</span>
                          )}
                        </div>
                      )}
                      {call.notes && <div className="text-[9px] text-muted-foreground mt-1 italic">"{call.notes}"</div>}
                    </div>
                    );
                  })}
                  {completedCalls.length === 0 && (
                    <p className="text-[9px] text-muted-foreground text-center py-4">Aucun historique</p>
                  )}
                </div>
              </div>
            ) : statusFilter === "to_treat" ? (
              /* ─── Onglet "À traiter" : incidents in_progress/dispatched ─── */
              <div className="flex-1 overflow-y-auto p-2.5">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                  Appels terminés — Intervention en cours
                </div>
                <div className="space-y-1.5">
                  {toTreatIncidents.map(incident => (
                    <div key={incident.id}
                      onClick={() => setSelectedCallId(incident.reference)}
                      className={cn(
                        "border p-2.5 transition-colors cursor-pointer rounded",
                        selectedCallId === incident.reference ? "border-primary/50 bg-primary/5" : "border-border hover:bg-accent/50"
                      )}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <div className={cn("w-5 h-5 flex items-center justify-center rounded",
                            incident.status === "dispatched" ? "bg-primary/10" :
                            incident.status === "en_route" ? "bg-primary/10" :
                            incident.status === "arrived" ? "bg-success/10" :
                            incident.status === "en_route_hospital" ? "bg-warning/10" :
                            incident.status === "arrived_hospital" ? "bg-success/10" :
                            "bg-warning/10"
                          )}>
                            {incident.status === "dispatched" ? <Play className="w-2.5 h-2.5 text-primary" /> :
                             incident.status === "en_route" ? <Navigation className="w-2.5 h-2.5 text-primary" /> :
                             incident.status === "arrived" ? <MapPin className="w-2.5 h-2.5 text-success" /> :
                             incident.status === "en_route_hospital" ? <Navigation className="w-2.5 h-2.5 text-warning" /> :
                             incident.status === "arrived_hospital" ? <MapPin className="w-2.5 h-2.5 text-success" /> :
                             <Clock className="w-2.5 h-2.5 text-warning" />}
                          </div>
                          <div>
                          <div className="text-[10px] font-medium text-foreground">{incident.caller_name || "Inconnu"}</div>
                            <div className="text-[9px] text-muted-foreground">{incident.caller_phone || "--"} · {incident.type.replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase())}</div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-0.5">
                          <span className={cn("text-[8px] font-bold uppercase px-1.5 py-0.5 rounded",
                            incident.status === "dispatched" ? "bg-primary/10 text-primary" :
                            incident.status === "en_route" ? "bg-primary/10 text-primary" :
                            incident.status === "arrived" ? "bg-success/10 text-success" :
                            incident.status === "en_route_hospital" ? "bg-warning/10 text-warning" :
                            incident.status === "arrived_hospital" ? "bg-success/10 text-success" :
                            "bg-warning/10 text-warning"
                          )}>
                            {incident.status === "dispatched" ? "Dispatché" :
                             incident.status === "en_route" ? "En route" :
                             incident.status === "arrived" ? "Sur zone" :
                             incident.status === "en_route_hospital" ? "→ Hôpital" :
                             incident.status === "arrived_hospital" ? "À l'hôpital" :
                             incident.status === "in_progress" ? "En cours" :
                             incident.status === "pending" ? "En attente" : "À traiter"}
                          </span>
                          <span className="text-[9px] text-muted-foreground">{formatDate(incident.created_at)}</span>
                        </div>
                      </div>
                      {incident.location_lat && (
                        <div className="text-[9px] text-muted-foreground flex items-center gap-1 mt-1">
                          <MapPin className="w-2.5 h-2.5" />
                          {incident.commune || `${incident.location_lat?.toFixed(4)}, ${incident.location_lng?.toFixed(4)}`}
                        </div>
                      )}
                      {incident.description && (
                        <div className="text-[9px] text-muted-foreground mt-1 truncate italic">
                          {incident.description.substring(0, 120)}
                        </div>
                      )}
                      <SOSQuestionnaireSection incidentId={incident.id} />
                      <div className="flex gap-1.5 mt-2">
                        {onOpenIntervention && (
                          <button
                            onClick={(e) => { e.stopPropagation(); onOpenIntervention(incident.reference); }}
                            className="flex-1 flex items-center justify-center gap-1.5 text-[10px] font-medium px-3 py-1.5 rounded bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                          >
                            <Navigation className="w-3 h-3" /> Gérer l'intervention
                          </button>
                        )}
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDeclasser(incident.id); }}
                          className="flex items-center justify-center gap-1 text-[10px] font-medium px-3 py-1.5 rounded bg-warning/10 text-warning hover:bg-warning/20 transition-colors"
                        >
                          <Ban className="w-3 h-3" /> Déclasser
                        </button>
                      </div>
                    </div>
                  ))}
                  {toTreatIncidents.length === 0 && (
                    <div className="flex items-center justify-center p-8 text-center">
                      <div>
                        <Check className="w-6 h-6 text-success/30 mx-auto mb-2" />
                        <p className="text-[10px] text-muted-foreground">Aucun incident à traiter</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : statusFilter === "history" ? (
              /* ─── Onglet "Historique" : incidents resolved/archived ─── */
              <div className="flex-1 overflow-y-auto p-2.5">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                  Incidents résolus & archivés
                </div>
                <div className="space-y-1.5">
                  {historyIncidents.slice(0, 50).map(incident => (
                    <div key={incident.id}
                      onClick={() => setSelectedCallId(incident.reference)}
                      className={cn(
                        "border p-2.5 transition-colors cursor-pointer rounded",
                        selectedCallId === incident.reference ? "border-primary/50 bg-primary/5" : "border-border hover:bg-accent/50"
                      )}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span className={cn("w-1.5 h-1.5 rounded-full",
                            incident.status === "resolved" ? "bg-success" : "bg-muted-foreground"
                          )} />
                          <span className="text-[10px] font-medium text-foreground">{incident.caller_name || "Inconnu"}</span>
                        </div>
                        <span className="text-[9px] text-muted-foreground">{formatDate(incident.created_at)}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                        <span>{incident.type.replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase())}</span>
                        <span>·</span>
                        <span className={cn("font-medium",
                          incident.priority === "critical" ? "text-critical" :
                          incident.priority === "high" ? "text-warning" : "text-muted-foreground"
                        )}>{incident.priority === "critical" ? "Urgence vitale" : incident.priority === "high" ? "Priorité élevée" : incident.priority === "medium" ? "Priorité normale" : "Faible priorité"}</span>
                        {incident.commune && <span>· 📍 {incident.commune}</span>}
                        <span className={cn("text-[8px] uppercase px-1 py-0.5 rounded",
                          incident.status === "resolved" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"
                        )}>
                          {incident.status === "resolved" ? "Résolu" : "Archivé"}
                        </span>
                      </div>
                      {incident.notes && <div className="text-[9px] text-muted-foreground mt-1 italic truncate">"{incident.notes}"</div>}
                    </div>
                  ))}
                  {historyIncidents.length === 0 && (
                    <p className="text-[9px] text-muted-foreground text-center py-4">Aucun historique</p>
                  )}
                </div>
              </div>
            ) : statusFilter === "declasse" ? (
              /* ─── Onglet "Déclassés" : canulars/fausses alertes ─── */
              <div className="flex-1 overflow-y-auto p-2.5">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                  Alertes déclassées — Canulars & fausses alertes
                </div>
                <div className="space-y-1.5">
                  {declassedIncidents.slice(0, 50).map(incident => (
                    <div key={incident.id}
                      onClick={() => setSelectedCallId(incident.reference)}
                      className={cn(
                        "border p-2.5 transition-colors cursor-pointer rounded",
                        selectedCallId === incident.reference ? "border-warning/50 bg-warning/5" : "border-border hover:bg-accent/50"
                      )}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <Ban className="w-3.5 h-3.5 text-warning" />
                          <span className="text-[10px] font-medium text-foreground">{incident.caller_name || "Inconnu"}</span>
                          <span className="text-[8px] uppercase px-1.5 py-0.5 rounded bg-warning/10 text-warning font-bold">Déclassé</span>
                        </div>
                        <span className="text-[9px] text-muted-foreground">{formatDate(incident.created_at)}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                        <span>{incident.caller_phone || "--"}</span>
                        <span>·</span>
                        <span>{incident.type.replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase())}</span>
                        {incident.commune && <span>· 📍 {incident.commune}</span>}
                      </div>
                      {incident.notes && <div className="text-[9px] text-muted-foreground mt-1 italic truncate">"{incident.notes}"</div>}
                      <button
                        onClick={(e) => { e.stopPropagation(); handleReprendre(incident.id); }}
                        className="mt-2 w-full flex items-center justify-center gap-1.5 text-[10px] font-medium px-3 py-1.5 rounded bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" /> Reprendre l'alerte
                      </button>
                    </div>
                  ))}
                  {declassedIncidents.length === 0 && (
                    <div className="flex items-center justify-center p-8 text-center">
                      <div>
                        <Ban className="w-6 h-6 text-muted-foreground/30 mx-auto mb-2" />
                        <p className="text-[10px] text-muted-foreground">Aucune alerte déclassée</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* ─── Onglet "En attente" : appels actifs ─── */
              <div className="flex-1 overflow-y-auto">
                {pendingCalls.length > 0 && (
                  <div className="p-2.5">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">URGENT — EN ATTENTE</div>
                    <div className="space-y-1.5">
                      {pendingCalls.map(call => {
                        const isPickedUp = activeCall?.id === call.id;
                        const isActiveCall = activeCall?.id === call.id;
                        const isSelected = selectedCallId === call.id;
                        const isRecording = activeRecordings.has(call.id);
                        const incidentId = getIncidentId(call.id);
                        const incident = incidents.find(i => i.reference === call.id);

                        // If operator is already on a call and this isn't their call, dim it
                        const shouldDim = isOperatorOnCall && !isPickedUp && !isActiveCall;

                        return (
                          <div key={call.id} onClick={() => setSelectedCallId(call.id)}
                            className={cn("border p-2.5 transition-colors cursor-pointer rounded",
                              shouldDim && "opacity-40",
                              isSelected ? "border-primary/50 bg-primary/5" :
                              isActiveCall ? "border-success/50 bg-success/5" :
                              isPickedUp ? "border-success/30 bg-success/5" :
                              "border-critical/30 bg-critical/5 hover:bg-critical/10"
                            )}>
                            <div className="flex items-start justify-between mb-1.5">
                              <div className="flex items-center gap-2">
                                <div className={cn("w-7 h-7 flex items-center justify-center rounded",
                                  isPickedUp || isActiveCall ? "bg-success/10" : "bg-accent"
                                )}>
                                  {isPickedUp || isActiveCall ? <PhoneIncoming className="w-3.5 h-3.5 text-success" /> : <User className="w-3.5 h-3.5 text-foreground" />}
                                </div>
                                <div>
                                  <div className="text-[11px] font-medium text-foreground">{call.citizenName}</div>
                                  <div className="text-[9px] text-muted-foreground">{call.phone} · {call.citizenAge} ans</div>
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-0.5">
                                <div className="flex items-center gap-1 text-[9px] text-muted-foreground">
                                  <Clock className="w-2.5 h-2.5" />{timeSince(call.timestamp)}
                                </div>
                                {incident?.commune && (
                                  <span className="text-[8px] text-primary font-medium flex items-center gap-0.5">
                                    <MapPin className="w-2 h-2" /> {incident.commune}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 mb-2">
                              <span className={cn("flex items-center gap-1 text-[9px] px-1.5 py-0.5 font-medium rounded",
                                call.type === "video" ? "bg-primary/10 text-primary" : "bg-warning/10 text-warning"
                              )}>
                                {call.type === "video" ? <Video className="w-2.5 h-2.5" /> : <Mic className="w-2.5 h-2.5" />}
                                {call.type.toUpperCase()}
                              </span>
                              <span className="text-[9px] text-muted-foreground font-mono">{call.id}</span>
                              {call.spamScore > 0 && <span className="flex items-center gap-0.5 text-[9px] text-warning"><AlertTriangle className="w-2.5 h-2.5" />Spam: {call.spamScore}</span>}
                              {(isPickedUp || isActiveCall) && (
                                <span className="text-[9px] text-success font-medium ml-auto">EN LIGNE</span>
                              )}
                              {isRecording && (
                                <span className="flex items-center gap-1 text-[9px] text-critical font-medium ml-auto">
                                  <Circle className="w-2 h-2 fill-critical animate-pulse" /> REC {formatDuration(recordingTimers[call.id] || 0)}
                                </span>
                              )}
                            </div>

                            {/* SOS Questionnaire responses inline */}
                            <SOSQuestionnaireSection incidentId={incidentId} />

                            <div className="flex gap-1.5 mt-2">
                              {!isPickedUp && !isActiveCall ? (
                                <>
                                  <button onClick={e => { e.stopPropagation(); if (!shouldDim) handlePickUp(call); }}
                                    disabled={shouldDim}
                                    className={cn("flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-success text-white font-semibold text-[10px] hover:bg-success/90 transition-colors rounded",
                                      shouldDim && "opacity-50 cursor-not-allowed"
                                    )}>
                                    <Phone className="w-3 h-3" /> DÉCROCHER
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); setSelectedCallId(call.id); }}
                                    className="px-2.5 py-1.5 bg-accent text-muted-foreground text-[10px] hover:bg-accent/80 transition-colors rounded">Détails</button>
                                  {incidentId && (
                                    <button onClick={e => { e.stopPropagation(); handleDeclasser(incidentId); }}
                                      className="px-2.5 py-1.5 bg-warning/10 text-warning text-[10px] font-medium hover:bg-warning/20 transition-colors rounded flex items-center gap-1">
                                      <Ban className="w-2.5 h-2.5" /> Déclasser
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  <button onClick={e => { e.stopPropagation(); onSelectCall(call); }}
                                    className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-primary text-primary-foreground font-semibold text-[10px] hover:bg-primary/90 transition-colors rounded">
                                    Assigner & Dispatch
                                  </button>
                                  {!isRecording ? (
                                    <button onClick={e => { e.stopPropagation(); handleStartRecording(call.id); }}
                                      className="px-2.5 py-1.5 bg-critical/10 text-critical text-[10px] hover:bg-critical/20 transition-colors rounded" title="Enregistrer">
                                      <Circle className="w-3 h-3 fill-critical" />
                                    </button>
                                  ) : (
                                    <button onClick={e => { e.stopPropagation(); handleStopRecording(call.id); }}
                                      className="px-2.5 py-1.5 bg-critical/10 text-critical text-[10px] hover:bg-critical/20 transition-colors animate-pulse rounded" title="Arrêter">
                                      <Square className="w-3 h-3 fill-critical" />
                                    </button>
                                  )}
                                  <button onClick={e => { e.stopPropagation(); onHangUp?.(call.id); }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-critical text-white font-bold text-[10px] uppercase tracking-wide hover:bg-critical/80 transition-colors rounded shadow-sm">
                                    <PhoneOff className="w-3.5 h-3.5" /> Raccrocher
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {triagedCalls.length > 0 && (
                  <div className="p-2.5 border-t border-border">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">EN TRIAGE</div>
                    <div className="space-y-1.5">
                      {triagedCalls.map(call => (
                        <div key={call.id} onClick={() => setSelectedCallId(call.id)}
                          className={cn("border p-2.5 transition-colors cursor-pointer rounded",
                            selectedCallId === call.id ? "border-primary/50 bg-primary/5" : "border-border hover:bg-accent/50"
                          )}>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className="w-5 h-5 bg-warning/10 flex items-center justify-center rounded"><User className="w-2.5 h-2.5 text-warning" /></div>
                              <div>
                                <div className="text-[10px] font-medium text-foreground">{call.citizenName}</div>
                                <div className="text-[9px] text-muted-foreground">{call.id}</div>
                              </div>
                            </div>
                            <span className="text-[9px] text-warning font-medium">Triage</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {pendingCalls.length === 0 && triagedCalls.length === 0 && (
                  <div className="flex-1 flex items-center justify-center p-8 text-center">
                    <div>
                      <Phone className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
                      <p className="text-[10px] text-muted-foreground">
                        {communeFilter ? `Aucun appel pour ${communeFilter}` : "Aucun appel en attente"}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel defaultSize={35} minSize={20}>
          <div className="h-full bg-card flex flex-col">
            {(() => {
              const matchingLine = selectedCallId && activeLines
                ? activeLines.find(l => l.channelName === selectedCallId && (l.status === "active" || l.status === "connecting"))
                : undefined;
              const remoteUser = matchingLine?.remoteUsers?.[0];
              return (
                <CallDetailPanel
                  call={selectedCall}
                  units={units}
                  onClose={() => setSelectedCallId(null)}
                  onDispatch={onSelectCall}
                  remoteVideoTrack={remoteUser?.videoTrack ?? null}
                  hasRemoteVideo={!!remoteUser?.videoTrack}
                  hasRemoteAudio={!!remoteUser?.audioTrack}
                  isLineActive={matchingLine?.status === "active"}
                  onCallCitizen={onCallCitizen}
                />
              );
            })()}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
      <BlacklistPanel open={showBlacklist} onClose={() => setShowBlacklist(false)} operatorId={operator?.id} />
    </div>
  );
}
