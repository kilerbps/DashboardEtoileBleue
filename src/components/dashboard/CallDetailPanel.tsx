/**
 * CallDetailPanel — Dossier d'intervention & Triage d'un appel SOS
 * Enrichi avec données temps réel : géolocalisation, triage mobile, réponses SOS, vidéo distante
 * + Télémétrie appareil citoyen + Recommandations temps réel + Sélecteur de statut incident
 */

import { useState, useEffect, useRef } from "react";
import { CitizenDossier } from "./CitizenDossier";
import { type SOSCall, type Unit } from "@/types/models";
import { getNearestUnits } from "@/lib/geo";
import { Phone, Video, Mic, X, Heart, MapPin, User, Clock, AlertTriangle, FileText, Send, ChevronDown, Shield, Droplets, Activity, Building2, Navigation, Loader2, Stethoscope, Wind, MessageCircleQuestion, Check, Radio, Smartphone, Battery, Wifi, WifiOff, MessageSquare, Play, Pause, Ban } from "lucide-react";
import { BlockCitizenButton } from "./BlacklistPanel";
import { cn } from "@/lib/utils";
import { MiniMapbox } from "./MiniMapbox";
import { supabase } from "@/integrations/supabase/client";
import { useHealthZoneLookup } from "@/hooks/useZones";
import { toast } from "sonner";
import { useCallerGeolocation } from "@/hooks/useCallerGeolocation";
import { useSOSResponses } from "@/hooks/useSupabaseData";
import { useSOSQuestions } from "@/hooks/useSOSQuestions";
import { SOSGravityScore, calculateGravityScore } from "./SOSGravityScore";
import { useAuth } from "@/contexts/AuthContext";
import { useSip } from "@/contexts/SipContext";
import type { IRemoteVideoTrack } from "agora-rtc-sdk-ng";
import { CopyableCoordinates } from "./CopyableCoordinates";
import { getMapboxAccessToken } from "@/config/mapbox";

/** Inline PBX callback button */
function PbxCallbackButton({ phoneNumber, callerName }: { phoneNumber: string; callerName?: string }) {
  const { makeCall, registrationState, activeCall } = useSip();
  const isReady = registrationState === "registered" && !activeCall;

  return (
    <button
      onClick={async () => {
        if (!isReady) {
          toast.error("PBX non connecté ou appel en cours");
          return;
        }
        await makeCall(phoneNumber, callerName);
        toast.success(`Appel PBX sortant vers ${callerName || phoneNumber}`);
      }}
      disabled={!isReady}
      className={cn(
        "w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10px] font-semibold transition-colors",
        isReady
          ? "bg-success/10 text-success border border-success/20 hover:bg-success/20"
          : "bg-muted text-muted-foreground border border-border cursor-not-allowed"
      )}
    >
      <Phone className="w-3 h-3" />
      Rappeler via PBX (GSM)
    </button>
  );
}

interface MobileTriageData {
  category?: string;
  isConscious?: boolean;
  isBreathing?: boolean;
  category_at?: string;
  isConscious_at?: string;
  isBreathing_at?: string;
  [key: string]: any;
}

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return "";
  const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diff < 0) return "";
  if (diff < 60) return `il y a ${diff}s`;
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)}h`;
  return `il y a ${Math.floor(diff / 86400)}j`;
}

interface CallDetailPanelProps {
  call: SOSCall | null;
  units: Unit[];
  onClose: () => void;
  onDispatch: (call: SOSCall) => void;
  remoteVideoTrack?: IRemoteVideoTrack | null;
  hasRemoteVideo?: boolean;
  hasRemoteAudio?: boolean;
  isLineActive?: boolean;
  onCallCitizen?: (citizenAuthUserId: string, citizenName: string, citizenPhone: string, incidentId?: string) => void;
}

type IncidentCategory = "agression" | "accident_route" | "malaise" | "incendie" | "vol" | "violences" | "noyade" | "autre";

const categoryLabels: Record<IncidentCategory, string> = {
  agression: "Agression",
  accident_route: "Accident de la route",
  malaise: "Malaise / Urgence médicale",
  incendie: "Incendie",
  vol: "Vol / Cambriolage",
  violences: "Violences domestiques",
  noyade: "Noyade",
  autre: "Autre",
};

const priorityLabels = { P1: "Critique", P2: "Urgent", P3: "Modéré", P4: "Faible" };
const priorityColors = {
  P1: "bg-critical/10 text-critical border-critical/30",
  P2: "bg-warning/10 text-warning border-warning/30",
  P3: "bg-primary/10 text-primary border-primary/30",
  P4: "bg-muted text-muted-foreground border-border",
};

const statusLabelsMap: Record<string, string> = {
  new: "Nouveau", pending: "En attente", dispatched: "Dispatché",
  en_route: "En route", arrived: "Arrivé", investigating: "Investigation",
  in_progress: "En cours", ended: "Terminé", resolved: "Résolu", archived: "Archivé",
};

const allStatuses = ["new", "pending", "dispatched", "en_route", "arrived", "investigating", "in_progress", "ended", "resolved", "archived"];

const priorityToIncidentPriority: Record<string, string> = {
  P1: "critical", P2: "high", P3: "medium", P4: "low",
};

interface CitizenData {
  full_name: string;
  phone: string | null;
  date_of_birth: string | null;
  address: string | null;
  notes: string | null;
  call_count: number | null;
  last_call_at: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
}

interface CitizenMessage {
  id: string;
  sender: "operator" | "citizen";
  content: string;
  type: "text" | "audio";
  audio_url?: string | null;
  audio_duration?: number | null;
  created_at: string;
}

export function CallDetailPanel({ call, units, onClose, onDispatch, remoteVideoTrack, hasRemoteVideo, hasRemoteAudio, isLineActive, onCallCitizen }: CallDetailPanelProps) {
  const { operator } = useAuth();
  const { getHealthZone } = useHealthZoneLookup();
  const [category, setCategory] = useState<IncidentCategory | "">("");
  const [priority, setPriority] = useState<"P1" | "P2" | "P3" | "P4">("P2");
  const [notes, setNotes] = useState("");
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [triageCompleted, setTriageCompleted] = useState(false);
  const [triageSaving, setTriageSaving] = useState(false);
  const [nearbyPlaces, setNearbyPlaces] = useState<{ name: string; type: string }[]>([]);
  const [nearbyStreets, setNearbyStreets] = useState<string[]>([]);
  const [geoLoading, setGeoLoading] = useState(false);
  const [citizenData, setCitizenData] = useState<CitizenData | null>(null);
  const [citizenLoading, setCitizenLoading] = useState(false);
  const [elapsedStr, setElapsedStr] = useState("");
  const [mobileTriageData, setMobileTriageData] = useState<MobileTriageData | null>(null);
  const [mobileTriageLegacy, setMobileTriageLegacy] = useState<string | null>(null);
  const [incidentId, setIncidentId] = useState<string | null>(null);
  const [citizenMessages, setCitizenMessages] = useState<CitizenMessage[]>([]);
  const [citizenMsgInput, setCitizenMsgInput] = useState("");
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const citizenMsgEndRef = useRef<HTMLDivElement>(null);
  const [citizenAuthId, setCitizenAuthId] = useState<string | null>(null);

  // Telemetry & recommendations state
  const [deviceTelemetry, setDeviceTelemetry] = useState<{ device_model?: string; battery_level?: string; network_state?: string } | null>(null);
  const [recommendedActions, setRecommendedActions] = useState("");
  const [recommendedFacility, setRecommendedFacility] = useState("");
  const [recoSaving, setRecoSaving] = useState(false);
  const [incidentStatus, setIncidentStatus] = useState<string>("new");
  const [healthStructures, setHealthStructures] = useState<{ id: string; name: string }[]>([]);
  const [showFacilityDropdown, setShowFacilityDropdown] = useState(false);
  const [showCitizenDossier, setShowCitizenDossier] = useState(false);

  const remoteVideoRef = useRef<HTMLDivElement>(null);

  // Fetch incident ID + telemetry from reference — with Realtime fallback for late creation
  useEffect(() => {
    if (!call) { setIncidentId(null); setDeviceTelemetry(null); setIncidentStatus("new"); setCitizenAuthId(null); return; }

    const applyIncident = (inc: any) => {
      setIncidentId(inc.id);
      setCitizenAuthId(inc.citizen_id ?? null);
      setDeviceTelemetry({ device_model: inc.device_model, battery_level: inc.battery_level, network_state: inc.network_state });
      setRecommendedActions(inc.recommended_actions || "");
      setRecommendedFacility(inc.recommended_facility || "");
      setIncidentStatus(inc.status || "new");
    };

    // Initial fetch
    supabase
      .from("incidents")
      .select("id, device_model, battery_level, network_state, recommended_actions, recommended_facility, status, citizen_id")
      .eq("reference", call.id)
      .limit(1)
      .then(({ data }) => {
        const inc = data?.[0];
        if (inc) { applyIncident(inc); } else { setIncidentId(null); }
      });

    // Realtime: catch late incident creation + updates (resolves race condition)
    const channel = supabase
      .channel(`incident-resolve-${call.id}-${Date.now()}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "incidents",
        filter: `reference=eq.${call.id}`,
      }, (payload) => {
        const inc = payload.new as any;
        if (inc?.id) applyIncident(inc);
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [call?.id]);

  // Fetch health structures for recommendation autocomplete
  useEffect(() => {
    supabase.from("health_structures").select("id, name").eq("is_open", true).order("name").then(({ data }) => {
      setHealthStructures(data || []);
    });
  }, []);

  // Send recommendations to DB
  const handleSendRecommendations = async () => {
    if (!incidentId) return;
    setRecoSaving(true);
    await supabase.from("incidents").update({
      recommended_actions: recommendedActions || null,
      recommended_facility: recommendedFacility || null,
    }).eq("id", incidentId);
    setRecoSaving(false);
    toast.success("Recommandations envoyées au citoyen");
  };

  // Change incident status
  const handleChangeStatus = async (newStatus: string) => {
    if (!incidentId) return;
    const updates: any = { status: newStatus };
    if (newStatus === "resolved") updates.resolved_at = new Date().toISOString();
    if (newStatus === "archived") updates.archived_at = new Date().toISOString();
    await supabase.from("incidents").update(updates).eq("id", incidentId);
    setIncidentStatus(newStatus);
    toast.success(`Statut mis à jour : ${statusLabelsMap[newStatus] || newStatus}`);
  };

  // Real-time caller geolocation
  const { position: callerPosition } = useCallerGeolocation(incidentId);

  // SOS responses from mobile
  const { data: sosResponses = [] } = useSOSResponses(incidentId);
  const { data: sosQuestions = [] } = useSOSQuestions();
  // Use DB gravity_score from mobile if available, otherwise calculate from individual responses
  const dbGravity = sosResponses.find(r => r.gravity_score > 0);
  const gravityScore = dbGravity ? dbGravity.gravity_score : calculateGravityScore(sosResponses, sosQuestions);
  const gravityLevel = dbGravity?.gravity_level || null;

  // Active questions for operator form
  const activeQuestions = (sosQuestions || []).filter(q => q.is_active);

  // Handle operator answering SOS questions
  const handleSOSAnswer = async (question: typeof activeQuestions[0], answer: string) => {
    if (!incidentId) return;
    const { error } = await supabase.from("sos_responses").upsert(
      {
        incident_id: incidentId,
        question_key: question.question_key,
        question_text: question.question_text,
        answer,
        answered_at: new Date().toISOString(),
      },
      { onConflict: "incident_id,question_key" }
    );
    if (error) {
      console.error("SOS upsert error:", error);
      toast.error("Erreur lors de la sauvegarde");
    }
  };

  // Play remote video track
  useEffect(() => {
    if (remoteVideoTrack && remoteVideoRef.current) {
      remoteVideoTrack.play(remoteVideoRef.current);
      return () => {
        remoteVideoTrack.stop();
      };
    }
  }, [remoteVideoTrack]);

  // Recherche citoyen dans users_directory par téléphone
  useEffect(() => {
    if (!call?.phone) { setCitizenData(null); return; }
    setCitizenLoading(true);
    const normalizedPhone = call.phone.replace(/\s/g, "");
    supabase
      .from("users_directory")
      .select("first_name, last_name, phone, date_of_birth, address, notes, call_count, last_call_at, emergency_contact_name, emergency_contact_phone")
      .or(`phone.eq.${normalizedPhone},phone.ilike.%${normalizedPhone.slice(-8)}%`)
      .limit(1)
      .then(({ data }) => {
        if (data && data.length > 0) {
          const d = data[0];
          setCitizenData({
            full_name: `${d.first_name} ${d.last_name}`.trim(),
            phone: d.phone,
            date_of_birth: d.date_of_birth,
            address: d.address,
            notes: d.notes,
            call_count: d.call_count,
            last_call_at: d.last_call_at,
            emergency_contact_name: d.emergency_contact_name ?? null,
            emergency_contact_phone: d.emergency_contact_phone ?? null,
          });
        } else {
          setCitizenData(null);
        }
        setCitizenLoading(false);
      });
  }, [call?.phone]);

  // Timer temps réel pour la durée d'attente
  useEffect(() => {
    if (!call) return;
    const update = () => {
      const elapsed = Math.floor((Date.now() - call.timestamp.getTime()) / 1000);
      setElapsedStr(elapsed < 60 ? `${elapsed}s` : `${Math.floor(elapsed / 60)}min ${elapsed % 60}s`);
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [call?.id, call?.timestamp]);

  // Reset triage quand on change d'appel
  useEffect(() => {
    setCategory("");
    setPriority("P2");
    setNotes("");
    setTriageCompleted(false);
  }, [call?.id]);

  // Fetch mobile triage data + Realtime subscription
  useEffect(() => {
    if (!call) { setMobileTriageData(null); setMobileTriageLegacy(null); return; }

    const parseTriage = (desc: string | null) => {
      if (!desc) { setMobileTriageData(null); setMobileTriageLegacy(null); return; }
      try {
        const parsed = JSON.parse(desc);
        if (typeof parsed === "object" && parsed !== null) {
          setMobileTriageData(parsed as MobileTriageData);
          setMobileTriageLegacy(null);
        } else {
          setMobileTriageData(null);
          setMobileTriageLegacy(desc);
        }
      } catch {
        setMobileTriageData(null);
        setMobileTriageLegacy(desc);
      }
    };

    // Initial fetch
    supabase
      .from("incidents")
      .select("description")
      .eq("reference", call.id)
      .limit(1)
      .then(({ data }) => {
        parseTriage(data?.[0]?.description ?? null);
      });

    // Realtime subscription for triage updates
    const channel = supabase
      .channel(`triage-rt-${call.id}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "incidents", filter: `reference=eq.${call.id}` },
        (payload) => {
          const newData = payload.new as any;
          if (newData.description !== undefined) {
            parseTriage(newData.description);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [call?.id]);

  // Reverse geocoding — use realtime position if available
  const displayLat = callerPosition?.lat ?? call?.lat ?? 0;
  const displayLng = callerPosition?.lng ?? call?.lng ?? 0;

  useEffect(() => {
    if (!call) return;
    setGeoLoading(true);
    setNearbyPlaces([]);
    setNearbyStreets([]);

    const lat = displayLat;
    const lng = displayLng;
    const token = getMapboxAccessToken();
    if (!token) {
      setGeoLoading(false);
      return;
    }
    const poiUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/hospital.json?proximity=${lng},${lat}&limit=3&types=poi&access_token=${token}`;
    const reverseUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=address,neighborhood,locality&limit=5&access_token=${token}`;

    Promise.all([
      fetch(poiUrl).then(r => r.json()).catch(() => ({ features: [] })),
      fetch(reverseUrl).then(r => r.json()).catch(() => ({ features: [] })),
    ]).then(([poiData, reverseData]) => {
      setNearbyPlaces((poiData.features || []).map((f: any) => ({
        name: f.text || f.place_name,
        type: f.properties?.category || "Structure",
      })));
      setNearbyStreets((reverseData.features || [])
        .filter((f: any) => f.place_type?.includes("address") || f.place_type?.includes("neighborhood"))
        .map((f: any) => f.place_name?.split(",")[0] || f.text)
        .filter(Boolean)
        .slice(0, 3));
      setGeoLoading(false);
    });
  }, [call?.id, displayLat, displayLng]);

  // Persister le triage dans la BDD
  const handleValidateTriage = async () => {
    if (!category || !call) return;
    setTriageSaving(true);

    const { data: incidents } = await supabase
      .from("incidents")
      .select("id")
      .eq("reference", call.id)
      .limit(1);

    if (incidents && incidents.length > 0) {
      await supabase.from("incidents").update({
        type: category,
        priority: priorityToIncidentPriority[priority] as any,
        notes: notes || null,
        description: notes || null,
      }).eq("id", incidents[0].id);
    }

    await supabase.from("call_history").update({
      notes: notes || null,
    }).eq("channel_name", call.id).eq("status", "active");

    setTriageCompleted(true);
    setTriageSaving(false);
    toast.success("Triage validé et sauvegardé");
  };

  // Load citizen messages + Realtime
  useEffect(() => {
    if (!citizenAuthId) { setCitizenMessages([]); return; }

    const loadMessages = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from("messages")
        .select("*")
        .or(`and(sender_id.eq.${user.id},recipient_id.eq.${citizenAuthId}),and(sender_id.eq.${citizenAuthId},recipient_id.eq.${user.id})`)
        .order("created_at", { ascending: true })
        .limit(100);

      if (data) {
        setCitizenMessages(data.map((m: any) => ({
          id: m.id,
          sender: m.sender_id === user.id ? "operator" : "citizen",
          content: m.content,
          type: m.type as "text" | "audio",
          audio_url: m.audio_url,
          audio_duration: m.audio_duration,
          created_at: m.created_at,
        })));
      }
    };
    loadMessages();

    const channel = supabase
      .channel(`citizen-msgs-${citizenAuthId}-${Date.now()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async (payload) => {
        const m = payload.new as any;
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        if (
          (m.sender_id === user.id && m.recipient_id === citizenAuthId) ||
          (m.sender_id === citizenAuthId && m.recipient_id === user.id)
        ) {
          setCitizenMessages(prev => {
            if (prev.some(msg => msg.id === m.id)) return prev;
            return [...prev, {
              id: m.id,
              sender: m.sender_id === user.id ? "operator" : "citizen",
              content: m.content,
              type: m.type,
              audio_url: m.audio_url,
              audio_duration: m.audio_duration,
              created_at: m.created_at,
            }];
          });
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [citizenAuthId]);

  // Auto-scroll citizen messages
  useEffect(() => {
    citizenMsgEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [citizenMessages]);

  // Send message to citizen
  const handleSendCitizenMessage = async () => {
    if (!citizenMsgInput.trim() || !citizenAuthId) return;
    const content = citizenMsgInput.trim();
    setCitizenMsgInput("");

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    await supabase.from("messages").insert({
      sender_id: user.id,
      recipient_id: citizenAuthId,
      recipient_type: "citoyen",
      content,
      type: "text",
      intervention_id: incidentId || null,
    });
  };

  if (!call) {
    return (
      <div className="flex-1 flex items-center justify-center text-center p-6">
        <div>
          <Phone className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-[10px] text-muted-foreground">Sélectionnez un appel pour le dossier d'intervention</p>
        </div>
      </div>
    );
  }

  const nearestUnits = getNearestUnits(call.lat, call.lng, units, 5);
  const citizenAge = citizenData?.date_of_birth
    ? Math.floor((Date.now() - new Date(citizenData.date_of_birth).getTime()) / (365.25 * 24 * 3600 * 1000))
    : call.citizenAge;

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* En-tête */}
      <div className="p-3 border-b border-border">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <div className={cn("w-5 h-5 flex items-center justify-center",
              call.type === "video" ? "bg-primary/10" : "bg-warning/10"
            )}>
              {call.type === "video" ? <Video className="w-3 h-3 text-primary" /> : <Mic className="w-3 h-3 text-warning" />}
            </div>
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">
              Dossier {call.type === "video" ? "Vidéo" : "Audio"}
            </div>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-3 h-3" />
          </button>
        </div>
        <div className="text-sm font-semibold text-foreground">{citizenData?.full_name || call.citizenName}</div>
        <div className="text-[10px] text-muted-foreground font-mono mt-0.5">{call.id}</div>
        <div className="flex items-center gap-2 mt-1.5">
          <span className="flex items-center gap-1 text-[9px] text-warning font-medium">
            <Clock className="w-2.5 h-2.5" /> {elapsedStr} d'attente
          </span>
          {call.spamScore > 0 && (
            <span className="flex items-center gap-1 text-[9px] text-warning">
              <AlertTriangle className="w-2.5 h-2.5" /> Spam: {call.spamScore}
            </span>
          )}
          {citizenData?.call_count && citizenData.call_count > 3 && (
            <span className="text-[9px] text-primary font-medium">{citizenData.call_count} appels</span>
          )}
          {citizenAuthId && operator?.id && (
            <BlockCitizenButton
              citizenId={citizenAuthId}
              citizenName={citizenData?.full_name || call.citizenName}
              operatorId={operator.id}
              incidentId={incidentId || undefined}
            />
          )}
        </div>
      </div>

      {/* Zone flux vidéo/audio */}
      <div className="p-3 border-b border-border">
        <div className="bg-muted/50 dark:bg-background/80 border border-border overflow-hidden">
          <div ref={remoteVideoRef} className="aspect-video flex items-center justify-center relative">
            {!hasRemoteVideo && (
              <div className="text-center">
                {hasRemoteAudio && isLineActive ? (
                  <>
                    <div className="flex items-end justify-center gap-0.5 h-12 mb-2">
                      {[1,2,3,4,5,6,7].map(i => (
                        <div key={i} className="w-1.5 bg-success rounded-full animate-pulse" style={{
                          height: `${8 + Math.random() * 28}px`,
                          animationDelay: `${i * 0.1}s`,
                          animationDuration: `${0.4 + Math.random() * 0.4}s`,
                        }} />
                      ))}
                    </div>
                    <div className="text-[9px] text-success font-medium">Audio en ligne · E2E</div>
                  </>
                ) : (
                  <>
                    <div className="w-12 h-12 bg-accent flex items-center justify-center mx-auto mb-2">
                      <User className="w-6 h-6 text-muted-foreground/50" />
                    </div>
                    <div className="text-[9px] text-muted-foreground">
                      {isLineActive ? "Connexion audio..." : call.type === "video" ? "Flux vidéo P2P en attente..." : "Canal audio en attente..."}
                    </div>
                  </>
                )}
              </div>
            )}
            {(hasRemoteAudio || hasRemoteVideo) && (
              <div className="absolute top-2 left-2 flex items-center gap-1 text-[9px] text-critical font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-critical animate-sos-blink" />
                EN LIGNE
              </div>
            )}
            <div className="absolute top-2 right-2 text-[9px] text-muted-foreground font-mono">
              {call.type.toUpperCase()} · E2E
            </div>
          </div>
        </div>
      </div>

      {/* Identité citoyen — enrichie depuis BDD */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <User className="w-2.5 h-2.5" /> Identité
          {citizenLoading && <Loader2 className="w-2.5 h-2.5 animate-spin text-primary" />}
          {citizenData && <span className="text-success text-[8px] font-normal ml-1">· BDD</span>}
        </div>
        <div className="space-y-1 text-xs">
          <div className="flex justify-between"><span className="text-muted-foreground">Nom</span><span className="text-foreground font-medium">{citizenData?.full_name || call.citizenName}</span></div>
          {citizenAge > 0 && (
            <div className="flex justify-between"><span className="text-muted-foreground">Âge</span><span className="text-foreground">{citizenAge} ans</span></div>
          )}
          <div className="flex justify-between"><span className="text-muted-foreground">Tél</span><span className="text-foreground font-mono">{call.phone}</span></div>
          {citizenData?.address && (
            <div className="flex justify-between"><span className="text-muted-foreground">Adresse</span><span className="text-foreground text-right max-w-[60%] truncate">{citizenData.address}</span></div>
          )}
          {call.bloodType && (
            <div className="flex justify-between">
              <span className="text-muted-foreground flex items-center gap-1"><Droplets className="w-2.5 h-2.5" /> Groupe</span>
              <span className="text-foreground font-semibold">{call.bloodType}</span>
            </div>
          )}
        </div>
      </div>

      {/* Dossier médical */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <Heart className="w-2.5 h-2.5" /> Médical
        </div>
        {call.medicalHistory.length > 0 ? (
          <div className="flex flex-wrap gap-0.5">
            {call.medicalHistory.map(item => (
              <span key={item} className="text-[9px] px-1.5 py-0.5 bg-warning/10 text-warning border border-warning/20">{item}</span>
            ))}
          </div>
        ) : citizenData?.notes ? (
          <div className="text-[9px] text-foreground">{citizenData.notes}</div>
        ) : (
          <span className="text-[9px] text-muted-foreground italic">Aucun antécédent</span>
        )}
        {(call.emergencyContact || citizenData?.emergency_contact_name) && (
          <div className="mt-2 p-2 bg-warning/5 border border-warning/20">
            <div className="text-[9px] text-warning font-semibold mb-1 flex items-center gap-1">
              <Phone className="w-2.5 h-2.5" /> Contact d'urgence
            </div>
            <div className="text-[10px] text-foreground font-medium">
              {citizenData?.emergency_contact_name || call.emergencyContact}
            </div>
            {citizenData?.emergency_contact_phone && (
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[10px] text-foreground font-mono">{citizenData.emergency_contact_phone}</span>
                <button
                  onClick={() => {
                    if (citizenData.emergency_contact_phone) {
                      window.open(`tel:${citizenData.emergency_contact_phone}`);
                    }
                  }}
                  className="text-[8px] px-1.5 py-0.5 bg-success/10 text-success border border-success/20 hover:bg-success/20 transition-colors"
                >
                  Appeler
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Messagerie citoyen */}
      {citizenAuthId && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
            <MessageSquare className="w-2.5 h-2.5" /> Messages Citoyen
            {citizenMessages.length > 0 && (
              <span className="ml-auto text-[8px] bg-primary/10 text-primary px-1.5 py-0.5 font-medium">{citizenMessages.length}</span>
            )}
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1 mb-2">
            {citizenMessages.length === 0 ? (
              <div className="text-[9px] text-muted-foreground italic text-center py-2">Aucun message</div>
            ) : citizenMessages.map(msg => (
              <div key={msg.id} className={cn("flex", msg.sender === "operator" ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[80%] px-2 py-1",
                  msg.sender === "operator" ? "bg-primary/10 text-foreground" : "bg-muted text-foreground"
                )}>
                  {msg.type === "audio" ? (
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => {
                        if (msg.audio_url) {
                          if (playingAudioId === msg.id) {
                            setPlayingAudioId(null);
                          } else {
                            setPlayingAudioId(msg.id);
                            const audio = new Audio(msg.audio_url);
                            audio.play();
                            audio.onended = () => setPlayingAudioId(null);
                          }
                        }
                      }}
                        className="w-4 h-4 flex items-center justify-center bg-primary text-primary-foreground flex-shrink-0">
                        {playingAudioId === msg.id ? <Pause className="w-2 h-2" /> : <Play className="w-2 h-2" />}
                      </button>
                      <span className="text-[9px] text-muted-foreground">{msg.audio_duration || 0}s</span>
                    </div>
                  ) : (
                    <p className="text-[10px]">{msg.content}</p>
                  )}
                  <div className="text-[8px] text-muted-foreground mt-0.5 text-right">
                    {new Date(msg.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              </div>
            ))}
            <div ref={citizenMsgEndRef} />
          </div>
          <div className="flex items-center gap-1">
            <input type="text" value={citizenMsgInput} onChange={e => setCitizenMsgInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleSendCitizenMessage()}
              placeholder="Message au citoyen..."
              className="flex-1 px-2 py-1 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
            <button onClick={handleSendCitizenMessage} disabled={!citizenMsgInput.trim()}
              className={cn("p-1.5 transition-colors",
                citizenMsgInput.trim() ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-muted text-muted-foreground"
              )}>
              <Send className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Statut de l'incident */}
      {incidentId && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
            <Shield className="w-2.5 h-2.5" /> Statut Incident
          </div>
          <div className="flex flex-wrap gap-1">
            {allStatuses.map(s => (
              <button key={s} onClick={() => handleChangeStatus(s)}
                className={cn("text-[9px] px-1.5 py-0.5 border transition-colors",
                  incidentStatus === s
                    ? "bg-primary/10 text-primary border-primary/30 font-semibold"
                    : "border-border text-muted-foreground hover:text-foreground hover:border-primary/20"
                )}>
                {statusLabelsMap[s] || s}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Télémétrie appareil citoyen */}
      {deviceTelemetry && (deviceTelemetry.device_model || deviceTelemetry.battery_level || deviceTelemetry.network_state) && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
            <Smartphone className="w-2.5 h-2.5" /> Appareil du Citoyen
          </div>
          <div className="space-y-1 text-xs">
            {deviceTelemetry.device_model && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Appareil</span>
                <span className="text-foreground font-medium">{deviceTelemetry.device_model}</span>
              </div>
            )}
            {deviceTelemetry.battery_level && (
              <div className="flex justify-between">
                <span className="text-muted-foreground flex items-center gap-1"><Battery className="w-2.5 h-2.5" /> Batterie</span>
                <span className={cn("font-medium", parseInt(deviceTelemetry.battery_level) < 20 ? "text-critical" : "text-foreground")}>
                  {deviceTelemetry.battery_level}%
                </span>
              </div>
            )}
            {deviceTelemetry.network_state && (
              <div className="flex justify-between">
                <span className="text-muted-foreground flex items-center gap-1">
                  {deviceTelemetry.network_state === "None" || deviceTelemetry.network_state === "Unknown"
                    ? <WifiOff className="w-2.5 h-2.5 text-warning" />
                    : <Wifi className="w-2.5 h-2.5" />}
                  Réseau
                </span>
                <span className={cn("font-medium",
                  deviceTelemetry.network_state === "None" || deviceTelemetry.network_state === "Unknown" ? "text-warning" : "text-foreground"
                )}>
                  {deviceTelemetry.network_state}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recommandations temps réel pour le citoyen */}
      {incidentId && !["resolved", "archived", "ended"].includes(incidentStatus) && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
            <Send className="w-2.5 h-2.5" /> Recommandations
            <span className="ml-auto flex items-center gap-1 text-[8px] text-primary font-normal">→ App mobile</span>
          </div>
          <div className="space-y-2">
            <div>
              <label className="text-[9px] text-muted-foreground mb-0.5 block">Actions recommandées</label>
              <textarea value={recommendedActions} onChange={e => setRecommendedActions(e.target.value)}
                placeholder="Restez calme, appliquez une pression sur la blessure..."
                rows={2}
                className="w-full px-2.5 py-1.5 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
            </div>
            <div className="relative">
              <label className="text-[9px] text-muted-foreground mb-0.5 block">Structure ciblée</label>
              <button onClick={() => setShowFacilityDropdown(!showFacilityDropdown)}
                className="w-full flex items-center justify-between px-2.5 py-1 bg-muted text-[10px] text-foreground border border-border hover:border-primary/30 transition-colors">
                <span className={recommendedFacility ? "text-foreground" : "text-muted-foreground"}>
                  {recommendedFacility || "Sélectionner une structure..."}
                </span>
                <ChevronDown className="w-2.5 h-2.5 text-muted-foreground" />
              </button>
              {showFacilityDropdown && (
                <div className="absolute z-20 top-full left-0 right-0 mt-0.5 bg-card border border-border shadow-lg overflow-hidden max-h-32 overflow-y-auto">
                  <button onClick={() => { setRecommendedFacility(""); setShowFacilityDropdown(false); }}
                    className="w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent transition-colors text-muted-foreground">Aucune</button>
                  {healthStructures.map(s => (
                    <button key={s.id} onClick={() => { setRecommendedFacility(s.name); setShowFacilityDropdown(false); }}
                      className={cn("w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent transition-colors",
                        recommendedFacility === s.name ? "bg-accent text-primary" : "text-foreground"
                      )}>{s.name}</button>
                  ))}
                </div>
              )}
            </div>
            <button onClick={handleSendRecommendations} disabled={recoSaving || (!recommendedActions && !recommendedFacility)}
              className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold transition-colors",
                (recommendedActions || recommendedFacility) && !recoSaving
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "bg-muted text-muted-foreground cursor-not-allowed"
              )}>
              {recoSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
              {recoSaving ? "Envoi..." : "Envoyer au citoyen"}
            </button>
          </div>
        </div>
      )}
      {(mobileTriageData || mobileTriageLegacy) && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
            <Stethoscope className="w-2.5 h-2.5" /> Triage Mobile
            <span className="ml-auto flex items-center gap-1 text-[8px] text-success font-normal">
              <Radio className="w-2 h-2" /> Temps réel
            </span>
          </div>
          {mobileTriageData ? (
            <div className="space-y-2">
              {mobileTriageData.category && (
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-muted-foreground">Nature</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 font-semibold">
                      {mobileTriageData.category}
                    </span>
                    {mobileTriageData.category_at && (
                      <span className="text-[8px] text-muted-foreground">{formatRelativeTime(mobileTriageData.category_at)}</span>
                    )}
                  </div>
                </div>
              )}
              {typeof mobileTriageData.isConscious === "boolean" && (
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-muted-foreground">Conscient ?</span>
                  <div className="flex items-center gap-1.5">
                    <span className={cn("text-[9px] px-1.5 py-0.5 border font-semibold",
                      mobileTriageData.isConscious
                        ? "bg-success/10 text-success border-success/20"
                        : "bg-critical/10 text-critical border-critical/20"
                    )}>
                      {mobileTriageData.isConscious ? "Oui" : "Non"}
                    </span>
                    {mobileTriageData.isConscious_at && (
                      <span className="text-[8px] text-muted-foreground">{formatRelativeTime(mobileTriageData.isConscious_at)}</span>
                    )}
                  </div>
                </div>
              )}
              {typeof mobileTriageData.isBreathing === "boolean" && (
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-muted-foreground flex items-center gap-1"><Wind className="w-2.5 h-2.5" /> Respire ?</span>
                  <div className="flex items-center gap-1.5">
                    <span className={cn("text-[9px] px-1.5 py-0.5 border font-semibold",
                      mobileTriageData.isBreathing
                        ? "bg-success/10 text-success border-success/20"
                        : "bg-critical/10 text-critical border-critical/20"
                    )}>
                      {mobileTriageData.isBreathing ? "Oui" : "Non"}
                    </span>
                    {mobileTriageData.isBreathing_at && (
                      <span className="text-[8px] text-muted-foreground">{formatRelativeTime(mobileTriageData.isBreathing_at)}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : mobileTriageLegacy ? (
            <div className="text-[10px] text-foreground whitespace-pre-wrap">{mobileTriageLegacy}</div>
          ) : null}
        </div>
      )}

      {/* Questionnaire SOS interactif — opérateur peut répondre */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <MessageCircleQuestion className="w-2.5 h-2.5" /> Questionnaire SOS
          <SOSGravityScore score={gravityScore} size="sm" />
          {activeQuestions.length > 0 && (
            (() => {
              const answered = sosResponses.filter(r => r.answer).length;
              const total = activeQuestions.length;
              const allAnswered = answered >= total;
              return (
                <span className={cn("ml-auto text-[8px] px-1.5 py-0.5 font-medium flex items-center gap-1",
                  allAnswered ? "bg-success/10 text-success" : "bg-primary/10 text-primary"
                )}>
                  {answered === 0 && !allAnswered && (
                    <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse flex-shrink-0" />
                  )}
                  {answered}/{total} {allAnswered ? "✓" : "en attente"}
                </span>
              );
            })()
          )}
        </div>
        {activeQuestions.length === 0 ? (
          <div className="text-[9px] text-muted-foreground italic">Aucune question configurée</div>
        ) : (
          <div className="space-y-2">
            {activeQuestions.map(q => {
              const existingResponse = sosResponses.find(r => r.question_key === q.question_key);
              const currentAnswer = existingResponse?.answer || null;
              const options = (q.options as any[] || []) as { label: string; weight: number }[];

              return (
                <div key={q.question_key} className="space-y-1">
                  <div className="text-[9px] text-muted-foreground flex items-center gap-1">
                    {currentAnswer ? <Check className="w-2.5 h-2.5 text-success" /> : <X className="w-2.5 h-2.5 text-muted-foreground/50" />}
                    {q.question_text}
                    {q.is_required && <span className="text-destructive">*</span>}
                  </div>
                  <div className="flex flex-wrap gap-1 pl-3.5">
                    {options.map(opt => (
                      <button
                        key={opt.label}
                        onClick={() => handleSOSAnswer(q, opt.label)}
                        className={cn(
                          "text-[9px] px-2 py-0.5 rounded-full border transition-colors",
                          currentAnswer === opt.label
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-muted/50 text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
                        )}
                      >
                        {opt.label}
                        {opt.weight > 0 && <span className="ml-0.5 opacity-60">+{opt.weight}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Position — temps réel */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <MapPin className="w-2.5 h-2.5" /> Position
          {callerPosition && (
            <span className="ml-auto flex items-center gap-1 text-[8px] text-success font-normal">
              <Radio className="w-2 h-2" /> GPS live · {formatRelativeTime(callerPosition.updatedAt.toISOString())}
            </span>
          )}
        </div>
        <div className="text-[10px] mb-1.5"><CopyableCoordinates lat={displayLat} lng={displayLng} precision={4} className="text-[10px]" /></div>
        <div className="border border-border overflow-hidden">
          <MiniMapbox lat={displayLat} lng={displayLng} showPulse className="h-28" zoom={16} />
        </div>
        {/* Zone de santé */}
        {(() => {
          const hz = getHealthZone(displayLat, displayLng);
          if (!hz) return null;
          return (
            <div className="mt-1.5 bg-success/5 border border-success/20 rounded px-2 py-1.5">
              <div className="text-[9px] font-semibold text-success flex items-center gap-1">
                <Stethoscope className="w-2.5 h-2.5" /> Zone de santé : {hz.zone_sante}
              </div>
              <div className="text-[8px] text-muted-foreground mt-0.5">
                👥 {hz.population.toLocaleString("fr-FR")} hab. · 🏥 {hz.nb_aires_sante} AS · ⚕️ {hz.nb_ess} ESS
              </div>
            </div>
          );
        })()}

        <div className="mt-2 space-y-1.5">
          {geoLoading && <div className="text-[9px] text-muted-foreground animate-pulse">Analyse de la zone...</div>}
          {nearbyStreets.length > 0 && (
            <div>
              <div className="text-[9px] text-muted-foreground flex items-center gap-1 mb-0.5">
                <Navigation className="w-2.5 h-2.5" /> Repères
              </div>
              {nearbyStreets.map((street, i) => (
                <div key={i} className="text-[10px] text-foreground pl-3.5">{street}</div>
              ))}
            </div>
          )}
          {nearbyPlaces.length > 0 && (
            <div>
              <div className="text-[9px] text-muted-foreground flex items-center gap-1 mb-0.5">
                <Building2 className="w-2.5 h-2.5" /> Structures proches
              </div>
              {nearbyPlaces.map((place, i) => (
                <div key={i} className="flex items-center gap-1.5 pl-3.5">
                  <span className="w-1.5 h-1.5 bg-success rounded-full flex-shrink-0" />
                  <span className="text-[10px] text-foreground truncate">{place.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Triage — avec persistance BDD */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <Activity className="w-2.5 h-2.5" /> Triage
        </div>

        <div className="mb-2">
          <label className="text-[9px] text-muted-foreground mb-0.5 block">Catégorie</label>
          <div className="relative">
            <button onClick={() => setShowCategoryDropdown(!showCategoryDropdown)}
              className="w-full flex items-center justify-between px-2.5 py-1 bg-muted text-[10px] text-foreground border border-border hover:border-primary/30 transition-colors">
              <span className={category ? "text-foreground" : "text-muted-foreground"}>
                {category ? categoryLabels[category] : "Sélectionner..."}
              </span>
              <ChevronDown className="w-2.5 h-2.5 text-muted-foreground" />
            </button>
            {showCategoryDropdown && (
              <div className="absolute z-20 top-full left-0 right-0 mt-0.5 bg-card border border-border shadow-lg overflow-hidden">
                {(Object.keys(categoryLabels) as IncidentCategory[]).map(cat => (
                  <button key={cat} onClick={() => { setCategory(cat); setShowCategoryDropdown(false); }}
                    className={cn("w-full text-left px-2.5 py-1.5 text-[10px] hover:bg-accent transition-colors",
                      category === cat ? "bg-accent text-primary" : "text-foreground"
                    )}>{categoryLabels[cat]}</button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mb-2">
          <label className="text-[9px] text-muted-foreground mb-0.5 block">Priorité</label>
          <div className="grid grid-cols-4 gap-0.5">
            {(["P1", "P2", "P3", "P4"] as const).map(p => (
              <button key={p} onClick={() => setPriority(p)}
                className={cn("px-1.5 py-1 text-[9px] font-semibold border transition-colors",
                  priority === p ? priorityColors[p] : "border-border text-muted-foreground hover:text-foreground"
                )}>{p}</button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-[9px] text-muted-foreground mb-0.5 block">Notes opérateur</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
            placeholder="Description, observations..." rows={2}
            className="w-full px-2.5 py-1.5 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
        </div>

        {!triageCompleted && (
          <button onClick={handleValidateTriage} disabled={!category || triageSaving}
            className={cn("w-full mt-2 flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold transition-colors",
              category && !triageSaving ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-muted text-muted-foreground cursor-not-allowed"
            )}>
            {triageSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
            {triageSaving ? "Enregistrement..." : "Valider le Triage"}
          </button>
        )}
        {triageCompleted && (
          <div className="mt-2 flex items-center gap-1.5 text-[9px] text-success font-medium">
            <Shield className="w-3 h-3" /> Triage validé — {categoryLabels[category as IncidentCategory]} · {priority}
          </div>
        )}
      </div>

      {/* Unités les plus proches */}
      {triageCompleted && nearestUnits.length > 0 && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">Unités Actives ({nearestUnits.length})</div>
          <div className="space-y-1.5">
            {nearestUnits.map(unit => {
              const statusLabel = unit.status === "available" ? "Disponible" : unit.status === "en_intervention" ? "En intervention" : unit.status === "en_patrouille" ? "Patrouille" : unit.status;
              const statusColor = unit.status === "available" ? "text-success" : "text-warning";
              return (
                <div key={unit.id} className="flex items-center justify-between px-2.5 py-1.5 bg-muted border border-border">
                  <div className="flex items-center gap-1.5">
                    <div className={cn("w-2 h-2",
                      unit.type === "police" ? "bg-police" : unit.type === "pompier" ? "bg-pompier" : "bg-medical"
                    )} />
                    <div>
                      <div className="text-[10px] font-medium text-foreground">{unit.callsign}</div>
                      <div className="text-[9px] text-muted-foreground">
                        {unit.hasGPS ? `${unit.distance.toFixed(1)} km · ~${unit.eta} min` : "Pas de GPS"}
                      </div>
                    </div>
                  </div>
                  <span className={cn("text-[8px] font-medium", statusColor)}>{statusLabel}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="p-3 space-y-2">
        {/* Rappeler le citoyen (Agora VoIP) */}
        {onCallCitizen && call.phone && (
          <button
            onClick={() => {
              onCallCitizen(
                citizenAuthId || "",
                citizenData?.full_name || call.citizenName,
                call.phone,
                incidentId || undefined
              );
              toast.success(`Appel sortant vers ${citizenData?.full_name || call.citizenName}`);
            }}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 transition-colors"
          >
            <Phone className="w-3 h-3" />
            Rappeler le citoyen (VoIP)
          </button>
        )}

        {/* Rappeler via PBX (IP to Mobile / GSM) */}
        {call.phone && (
          <PbxCallbackButton phoneNumber={call.phone} callerName={citizenData?.full_name || call.citizenName} />
        )}

        <button onClick={() => onDispatch(call)}
          className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10px] font-semibold transition-colors",
            triageCompleted ? "bg-success text-foreground hover:bg-success/90" : "bg-accent text-foreground hover:bg-accent/80"
          )}>
          <Send className="w-3 h-3" />
          {triageCompleted ? "Procéder au Dispatch" : "Dispatch Direct"}
        </button>
        
        <button onClick={async () => {
          try {
            const { error: incErr } = await supabase.from("incidents").update({
              status: "archived" as any,
              archived_at: new Date().toISOString(),
            }).eq("reference", call.id);
            
            await supabase.from("call_queue").update({
              status: "completed",
              completed_at: new Date().toISOString(),
            }).eq("channel_name", call.id).in("status", ["waiting", "assigned", "answered"]);
            
            if (!incErr) {
              toast.success("Incident archivé");
              onClose();
            }
          } catch (err) {
            toast.error("Erreur lors de l'archivage");
          }
        }}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-muted text-muted-foreground hover:bg-accent hover:text-foreground transition-colors border border-border">
          <Shield className="w-3 h-3" />
          Archiver l'incident
        </button>

        {incidentId && (
          <button onClick={() => setShowCitizenDossier(true)}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10px] font-semibold bg-primary/10 text-primary hover:bg-primary/20 border border-primary/30 transition-colors">
            <FileText className="w-3 h-3" /> Dossier Citoyen Complet
          </button>
        )}
      </div>

      {showCitizenDossier && incidentId && (
        <CitizenDossier
          incidentId={incidentId}
          incidentRef={call.id}
          citizenName={call.citizenName}
          citizenPhone={call.phone}
          onClose={() => setShowCitizenDossier(false)}
        />
      )}
    </div>
  );
}
