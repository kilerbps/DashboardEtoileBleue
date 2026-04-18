/**
 * Index — Page principale du centre d'appels d'urgence
 *
 * Orchestrateur central : Radar, Centre d'appels, Dispatch, Flotte, Agents, etc.
 *
 * FLUX D'APPELS :
 * 1. SOS entrants (citoyens → centre) — catégorie "sos"
 * 2. Sortants vers citoyens/unités — catégorie "outbound" / "field"
 * 3. Inter-opérateurs — catégorie "internal"
 * 4. Transferts d'appels entre opérateurs
 */

import { useState, useCallback, useMemo, useEffect, useRef, lazy, Suspense } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { OperationalSidebar } from "@/components/dashboard/OperationalSidebar";
import { KPIStrip } from "@/components/dashboard/KPIStrip";
import { RadarModule } from "@/components/dashboard/RadarModule";
import { CallCenterModule } from "@/components/dashboard/CallCenterModule";
import { IncomingOperatorCallOverlay } from "@/components/dashboard/IncomingOperatorCallOverlay";
import { OutgoingCallOverlay } from "@/components/dashboard/OutgoingCallOverlay";
import { IncomingTransferOverlay } from "@/components/dashboard/IncomingTransferOverlay";
import { TransferCallDialog } from "@/components/dashboard/TransferCallDialog";
import { FloatingCallWidget } from "@/components/dashboard/FloatingCallWidget";
import { VideoCallPanel } from "@/components/dashboard/VideoCallPanel";
import { TranscriptionPanel } from "@/components/dashboard/TranscriptionPanel";
import { FullscreenCallPanel } from "@/components/dashboard/FullscreenCallPanel";
import { NotificationCenter } from "@/components/dashboard/NotificationCenter";
import { OperatorPanel } from "@/components/dashboard/OperatorPanel";
import { useMultiCall } from "@/hooks/useMultiCall";
import { useOperatorCalls } from "@/hooks/useOperatorCalls";
import { useCallTransfer } from "@/hooks/useCallTransfer";
import { useCallQueue, type QueueEntry } from "@/hooks/useCallQueue";
import { useUnits, useIncidents, useStructures, useSignalements, useUsersDirectory, type DBUnit, type DBStructure, type DBIncident } from "@/hooks/useSupabaseData";
import { useActiveRescuers } from "@/hooks/useActiveRescuers";
import { supabase } from "@/integrations/supabase/client";
import { type SOSCall, type Unit } from "@/types/models";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { GlobalCallAlertBanner } from "@/components/dashboard/GlobalCallAlertBanner";
import { QuickQueuePeek } from "@/components/dashboard/QuickQueuePeek";
import { SipActiveCallBar } from "@/components/dashboard/SipActiveCallBar";
import { SipConfigPanel } from "@/components/dashboard/SipConfigPanel";
import { buildDisplayQueue } from "@/lib/callQueueDisplay";

// Lazy-loaded secondary modules — reduces initial bundle by ~40%
const DispatchModule = lazy(() => import("@/components/dashboard/DispatchModule").then(m => ({ default: m.DispatchModule })));
const FleetModule = lazy(() => import("@/components/dashboard/FleetModule").then(m => ({ default: m.FleetModule })));
const CitizenDBModule = lazy(() => import("@/components/dashboard/CitizenDBModule").then(m => ({ default: m.CitizenDBModule })));
const AnalyticsModule = lazy(() => import("@/components/dashboard/AnalyticsModule").then(m => ({ default: m.AnalyticsModule })));
const StructuresModule = lazy(() => import("@/components/dashboard/StructuresModule").then(m => ({ default: m.StructuresModule })));
const PersonnelModule = lazy(() => import("@/components/dashboard/PersonnelModule").then(m => ({ default: m.PersonnelModule })));
const UsersDirectoryModule = lazy(() => import("@/components/dashboard/UsersDirectoryModule").then(m => ({ default: m.UsersDirectoryModule })));
const SignalementsModule = lazy(() => import("@/components/dashboard/SignalementsModule").then(m => ({ default: m.SignalementsModule })));
const CitizenNotificationsModule = lazy(() => import("@/components/dashboard/CitizenNotificationsModule").then(m => ({ default: m.CitizenNotificationsModule })));
const CallHistoryModule = lazy(() => import("@/components/dashboard/CallHistoryModule").then(m => ({ default: m.CallHistoryModule })));
const SOSQuestionsManager = lazy(() => import("@/components/dashboard/SOSQuestionsManager").then(m => ({ default: m.SOSQuestionsManager })));
const ZoneManagementModule = lazy(() => import("@/components/dashboard/ZoneManagementModule").then(m => ({ default: m.ZoneManagementModule })));
const InteroperabilityModule = lazy(() => import("@/components/dashboard/InteroperabilityModule").then(m => ({ default: m.InteroperabilityModule })));

const LazyFallback = () => (
  <div className="flex items-center justify-center h-full">
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <div className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      Chargement du module…
    </div>
  </div>
);

export type ModuleId = "radar" | "callcenter" | "dispatch" | "fleet" | "personnel" | "structures" | "directory" | "analytics" | "signalements" | "team" | "citizen-notifications" | "call-history" | "sos-config" | "zones-config" | "dhis2-sync" | "sip-config";

function incidentToSOSCall(incident: DBIncident): SOSCall | null {
  if (incident.location_lat == null || incident.location_lng == null) return null;
  return {
    id: incident.reference,
    citizenName: incident.caller_name || "Inconnu",
    citizenAge: 0,
    phone: incident.caller_phone || "",
    lat: incident.location_lat,
    lng: incident.location_lng,
    type: "audio",
    timestamp: new Date(incident.created_at),
    bloodType: "",
    emergencyContact: "",
    medicalHistory: [],
    spamScore: 0,
    status: incident.status === "new" ? "pending" : incident.status === "in_progress" ? "on_scene" : incident.status === "dispatched" ? "assigned" : incident.status === "resolved" ? "resolved" : incident.status === "ended" ? "resolved" : "pending",
  };
}

function dbUnitToLegacy(u: DBUnit, rescuers?: import("@/hooks/useActiveRescuers").ActiveRescuer[], agentsByUnit?: Map<string, string>) {
  let lat = u.location_lat ?? null as any;
  let lng = u.location_lng ?? null as any;
  let lastUpdate = u.last_location_update || null;

  // If unit has no GPS, try to find a rescuer assigned to this unit
  if ((lat == null || lat === 0) && rescuers && agentsByUnit) {
    const authUserId = agentsByUnit.get(u.id);
    if (authUserId) {
      const rescuer = rescuers.find(r => r.user_id === authUserId);
      if (rescuer) {
        lat = rescuer.lat;
        lng = rescuer.lng;
        lastUpdate = rescuer.updated_at;
      }
    }
  }

  return {
    id: u.id,
    callsign: u.callsign,
    type: u.type as any,
    status: u.status === "dispatched" ? "en_intervention" as const : u.status === "en_route" ? "en_intervention" as const : u.status === "on_scene" ? "en_intervention" as const : u.status === "available" ? "available" as const : u.status === "offline" ? "hors_ligne" as const : u.status === "returning" ? "en_patrouille" as const : "available" as const,
    lat,
    lng,
    heading: u.heading ?? 0,
    agentName: u.agent_name || "Non assigné",
    battery: u.battery ?? 0,
    network: (u.network || "—") as any,
    appVersion: u.app_version || "—",
    tabletId: u.tablet_id || "",
    assignedAgentIds: u.personnel || [],
    vehicleType: u.vehicle_type || "",
    vehiclePlate: u.vehicle_plate || "",
    lastLocationUpdate: lastUpdate,
    hasGPS: lat !== null && lat !== 0 && lng !== null && lng !== 0,
  };
}

function dbStructureToLegacy(s: DBStructure) {
  if (s.lat == null || s.lng == null) return null;
  return {
    id: s.id,
    name: s.name,
    type: s.type as any,
    lat: s.lat,
    lng: s.lng,
    address: s.address,
    phone: s.phone,
    capacity: s.capacity || 0,
    availableBeds: s.available_beds || 0,
    operatingHours: s.operating_hours || "24h/24",
    specialties: (s.specialties || []) as any[],
    equipment: s.equipment || [],
    isOpen: s.is_open ?? true,
    contactPerson: s.contact_person || "",
    rating: s.rating || undefined,
  };
}

const ALLOWED_DASHBOARD_ROLES = ["operateur", "admin", "superviseur"];

interface PendingSOSAnswerPayload {
  channelName: string;
  incidentId?: string | null;
  callerName?: string | null;
  callerPhone?: string | null;
  callerLat?: number | null;
  callerLng?: number | null;
  createdAt?: string;
}

function buildSOSCallFromSources(
  channelName: string,
  incident?: DBIncident | null,
  queueEntry?: QueueEntry | null,
  pending?: PendingSOSAnswerPayload | null,
): SOSCall {
  const createdAt = incident?.created_at || queueEntry?.created_at || pending?.createdAt || new Date().toISOString();

  return {
    id: channelName,
    citizenName: incident?.caller_name || queueEntry?.caller_name || pending?.callerName || "Inconnu",
    citizenAge: 0,
    phone: incident?.caller_phone || queueEntry?.caller_phone || pending?.callerPhone || "",
    lat: incident?.location_lat ?? queueEntry?.caller_lat ?? pending?.callerLat ?? 0,
    lng: incident?.location_lng ?? queueEntry?.caller_lng ?? pending?.callerLng ?? 0,
    type: "audio",
    timestamp: new Date(createdAt),
    bloodType: "",
    emergencyContact: "",
    medicalHistory: [],
    spamScore: 0,
    status: "pending",
  };
}

const Index = () => {
  const [activeModule, setActiveModule] = useState<ModuleId>("radar");
  const [radarResetKey, setRadarResetKey] = useState(0);

  const handleModuleChange = useCallback((module: ModuleId) => {
    if (module === "radar" && activeModule === "radar") {
      setRadarResetKey(k => k + 1);
    }
    setActiveModule(module);
  }, [activeModule]);
  const isMobile = useIsMobile();
  const [selectedCall, setSelectedCall] = useState<SOSCall | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const { operator, loading: authLoading } = useAuth();


  const { data: dbUnits = [] } = useUnits();
  const { data: dbIncidents = [] } = useIncidents();
  const activeRescuers = useActiveRescuers();
  const { data: dbStructures = [] } = useStructures();
  const { data: dbSignalements = [] } = useSignalements();
  const { data: rescuerAgents = [] } = useUsersDirectory(["secouriste", "volontaire"]);

  // Build map: unit_id -> auth_user_id for rescuer GPS enrichment
  const agentsByUnit = useMemo(() => {
    const map = new Map<string, string>();
    rescuerAgents.forEach(a => {
      if (a.assigned_unit_id && a.auth_user_id) {
        map.set(a.assigned_unit_id, a.auth_user_id);
      }
    });
    return map;
  }, [rescuerAgents]);

  const allLegacyUnits = useMemo(() => dbUnits.map(u => dbUnitToLegacy(u, activeRescuers, agentsByUnit)), [dbUnits, activeRescuers, agentsByUnit]);
  // Units with GPS for the radar, all units for the fleet
  const legacyUnitsWithGPS = useMemo(() => allLegacyUnits.filter(u => (u as any).hasGPS), [allLegacyUnits]);
  const legacyUnits = allLegacyUnits;
  // Build SOSCall projections from the canonical displayQueue (computed below)
  // Legacy `legacySOSCalls` has been removed — all views now use `displayQueueSOSCalls`.
  const legacyStructures = useMemo(() => dbStructures.map(dbStructureToLegacy).filter((s): s is NonNullable<typeof s> => s !== null), [dbStructures]);

  // Multi-call management
  const multiCall = useMultiCall();

  // Inter-operator calls
  const operatorCalls = useOperatorCalls(operator?.id ?? null);

  // Call transfers
  const callTransfer = useCallTransfer(operator?.id ?? null);

  // Internal incoming calls are now handled by GlobalIncomingCallsTerminal

  // Call queue — no onCallAssigned here (handled by GlobalIncomingCallsTerminal)
  const callQueue = useCallQueue(operator?.id ?? null);

  // Exclude channels already active on a line (answered calls) to prevent re-ringing
  const activeLineChannels = useMemo(
    () => new Set(multiCall.lines.map((l) => l.call.id)),
    [multiCall.lines],
  );

  // Channels terminated by other operators (received via CustomEvent from GlobalIncomingCallsTerminal)
  const [externalTerminatedChannels, setExternalTerminatedChannels] = useState<Set<string>>(new Set());

  useEffect(() => {
    const handler = (e: Event) => {
      const channelName = (e as CustomEvent).detail?.channelName;
      if (channelName) {
        setExternalTerminatedChannels((prev) => {
          if (prev.has(channelName)) return prev;
          const next = new Set(prev);
          next.add(channelName);
          return next;
        });
      }
    };
    window.addEventListener("terminated-channel", handler);
    return () => window.removeEventListener("terminated-channel", handler);
  }, []);

  // Clean up old external terminated channels every 2 minutes
  useEffect(() => {
    if (externalTerminatedChannels.size === 0) return;
    const timer = setTimeout(() => setExternalTerminatedChannels(new Set()), 120_000);
    return () => clearTimeout(timer);
  }, [externalTerminatedChannels]);

  // Merge active lines + externally terminated channels for filtering
  const mergedTerminatedChannels = useMemo(() => {
    const merged = new Set(activeLineChannels);
    for (const ch of externalTerminatedChannels) merged.add(ch);
    return merged;
  }, [activeLineChannels, externalTerminatedChannels]);

  const displayQueue = useMemo(
    () => buildDisplayQueue(callQueue.queue, dbIncidents, operator?.id ?? null, operator?.userId ?? null, mergedTerminatedChannels),
    [callQueue.queue, dbIncidents, operator?.id, operator?.userId, mergedTerminatedChannels],
  );

  /** SOSCall projections built from displayQueue — replaces legacy incident-based calls */
  const displayQueueSOSCalls = useMemo(() => {
    return displayQueue
      .filter(e => e.status === "waiting" || e.status === "assigned")
      .map((entry): SOSCall | null => {
        const incident = dbIncidents.find(i => i.reference === entry.channel_name);
        const lat = incident?.location_lat ?? entry.caller_lat ?? 0;
        const lng = incident?.location_lng ?? entry.caller_lng ?? 0;
        if (lat === 0 && lng === 0) return null;
        return {
          id: entry.channel_name,
          citizenName: entry.caller_name || incident?.caller_name || "Inconnu",
          citizenAge: 0,
          phone: entry.caller_phone || incident?.caller_phone || "",
          lat,
          lng,
          type: "audio",
          timestamp: new Date(entry.created_at),
          bloodType: "",
          emergencyContact: "",
          medicalHistory: [],
          spamScore: 0,
          status: "pending",
        };
      })
      .filter((c): c is SOSCall => c !== null);
  }, [displayQueue, dbIncidents]);

  const displayQueueStats = useMemo(() => {
    const waitingCalls = displayQueue.filter((entry) => entry.status === "waiting");
    const waitTimes = waitingCalls.map((entry) => (Date.now() - new Date(entry.created_at).getTime()) / 1000);

    return {
      ...callQueue.stats,
      totalWaiting: waitingCalls.length,
      criticalWaiting: waitingCalls.filter((entry) => entry.priority === "critical").length,
      highWaiting: waitingCalls.filter((entry) => entry.priority === "high").length,
      mediumWaiting: waitingCalls.filter((entry) => entry.priority === "medium").length,
      lowWaiting: waitingCalls.filter((entry) => entry.priority === "low").length,
      avgWaitSeconds: waitTimes.length > 0 ? Math.round(waitTimes.reduce((sum, value) => sum + value, 0) / waitTimes.length) : 0,
      longestWaitSeconds: waitTimes.length > 0 ? Math.round(Math.max(...waitTimes)) : 0,
      totalAssigned: displayQueue.filter((entry) => entry.status === "assigned").length,
    };
  }, [displayQueue, callQueue.stats]);

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [focusedStructure, setFocusedStructure] = useState<any | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<{ lng: number; lat: number; zoom?: number; targetType?: "unit" | "citizen" | "structure" | "sos" | "coordinates"; targetId?: string; targetLabel?: string; targetSublabel?: string } | null>(null);
  const [answeredCallIds, setAnsweredCallIds] = useState<Set<string>>(new Set());
  const [transcriptionOpen, setTranscriptionOpen] = useState(false);
  const [transcriptionExpanded, setTranscriptionExpanded] = useState(false);
  const [fullscreenCall, setFullscreenCall] = useState(false);
  const endingLinesRef = useRef<Set<string>>(new Set()); // debounce guard for handleEndLine
  const answeringCallsRef = useRef<Set<string>>(new Set()); // debounce guard for answer actions
  const handlePickUpRef = useRef<((call: SOSCall, alreadyClaimed?: boolean) => void) | null>(null);

  // Track which operator_call IDs map to which Agora lines
  const [operatorCallMap, setOperatorCallMap] = useState<Map<string, string>>(new Map());

  const activeCall = multiCall.activeLine?.call ?? null;
  const showVideoPanel = multiCall.activeLine?.isVideoOn ?? false;

  // === Watch outgoing operator call — join Agora ONLY when callee answers ===
  const prevOutgoingStatus = useRef<string | null>(null);
  useEffect(() => {
    const outgoing = operatorCalls.outgoingCall;
    const prevStatus = prevOutgoingStatus.current;
    
    if (outgoing && outgoing.status === "active" && prevStatus === "ringing") {
      const opCall: SOSCall = {
        id: outgoing.channel_name,
        citizenName: outgoing.callee_name,
        citizenAge: 0, phone: "",
        lat: 0, lng: 0,
        type: outgoing.call_type === "video" ? "video" : "audio",
        timestamp: new Date(),
        bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
      };
      multiCall.startLine(opCall, { category: "internal", withVideo: outgoing.call_type === "video" }).then(lineId => {
        if (lineId) {
          setOperatorCallMap(prev => new Map(prev).set(lineId, outgoing.id));
        }
      });
      toast.success(`${outgoing.callee_name} a répondu`);
    }
    
    prevOutgoingStatus.current = outgoing?.status ?? null;
  }, [operatorCalls.outgoingCall, multiCall]);

  // (Realtime listener for outgoing call status is placed after handleEndLine declaration)

  // Watch for outgoing transfer acceptance → end the sender's line
  const prevOutgoing = useRef(callTransfer.pendingOutgoingTransfer);
  useEffect(() => {
    const prev = prevOutgoing.current;
    const curr = callTransfer.pendingOutgoingTransfer;
    if (prev && !curr) {
      const lineId = prev.context_data?.lineId;
      if (lineId) {
        const line = multiCall.lines.find(l => l.id === lineId);
        if (line) {
          setAnsweredCallIds(p => { const n = new Set(p); n.delete(line.call.id); return n; });
          multiCall.endLine(lineId);
        }
      }
    }
    prevOutgoing.current = curr;
  }, [callTransfer.pendingOutgoingTransfer, multiCall]);

  const handleOutboundCall = useCallback(async (phone: string, name: string) => {
    const fakeCall: SOSCall = {
      id: `OUT-${Date.now()}`, citizenName: name, citizenAge: 0, phone,
      lat: 0, lng: 0, type: "audio", timestamp: new Date(),
      bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
    };
    multiCall.startLine(fakeCall, { category: "outbound" });
    setAnsweredCallIds(prev => new Set(prev).add(fakeCall.id));

    await supabase.from("call_history").insert({
      channel_name: fakeCall.id,
      caller_name: name,
      caller_phone: phone,
      call_type: "outgoing" as const,
      status: "ringing" as const,
      has_video: false,
      operator_id: operator?.id || null,
    });
  }, [multiCall, operator]);

  /** Call a citizen — aligns with the mobile incoming-call contract (CENTRALE-* + pre-generated Agora token) */
  const handleCallCitizen = useCallback(async (citizenAuthUserId: string, citizenName: string, citizenPhone: string, incidentId?: string) => {
    const channelName = `CENTRALE-${citizenAuthUserId.slice(0, 8)}-${Date.now()}`;
    const callerName = operator ? `${operator.firstName} ${operator.lastName}` : "Opérateur";
    const citizenCall: SOSCall = {
      id: channelName, citizenName, citizenAge: 0, phone: citizenPhone,
      lat: 0, lng: 0, type: "audio", timestamp: new Date(),
      bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
    };

    const { data: tokenData, error: tokenError } = await supabase.functions.invoke("agora-token", {
      body: { channelName, uid: 0, role: "publisher", expireTime: 3600 },
    });

    if (tokenError || !tokenData?.token) {
      console.error("[handleCallCitizen] Agora token error:", tokenError || tokenData);
      toast.error("Impossible de préparer l'appel citoyen");
      return;
    }

    const { data: insertedCall, error: insertError } = await supabase.from("call_history").insert({
      channel_name: channelName,
      caller_name: callerName,
      caller_phone: null,
      call_type: "audio" as const,
      status: "ringing" as const,
      has_video: false,
      operator_id: operator?.id || null,
      citizen_id: citizenAuthUserId,
      incident_id: incidentId || null,
      agora_token: tokenData.token,
      agora_uid: 0,
    }).select("id").single();

    if (insertError || !insertedCall?.id) {
      console.error("[handleCallCitizen] call_history insert error:", insertError);
      toast.error("Impossible d'initialiser l'appel citoyen");
      return;
    }

    supabase.functions.invoke("send-call-push", {
      body: {
        citizen_id: citizenAuthUserId,
        channel_name: channelName,
        caller_name: callerName,
        call_id: insertedCall.id,
        call_type: "audio",
        has_video: false,
      },
    }).catch(err => console.warn("Push FCM error:", err));

    multiCall.startLine(citizenCall, { category: "outbound" });
    setAnsweredCallIds(prev => new Set(prev).add(channelName));

    if (operator) {
      await supabase.from("users_directory").update({
        is_on_call: true,
        active_call_id: channelName,
      } as any).eq("id", operator.id);
    }

    const statusChannel = supabase
      .channel(`outgoing-status-${channelName}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "call_history",
        filter: `channel_name=eq.${channelName}`,
      }, (payload: any) => {
        if (payload.new?.status === "active" && payload.old?.status === "ringing") {
          toast.success(`📞 ${citizenName} a décroché`);
          supabase.removeChannel(statusChannel);
        }
      })
      .subscribe();

    setTimeout(() => { supabase.removeChannel(statusChannel); }, 60000);
    toast.info(`📞 Appel vers ${citizenName}...`);
  }, [multiCall, operator]);

  const handleCallUnit = useCallback(async (unit: Unit, type: "audio" | "video") => {
    try {
      // Look up the agent's auth_user_id from the unit
      const { data: agentProfile } = await supabase
        .from("users_directory")
        .select("auth_user_id")
        .eq("assigned_unit_id", unit.id)
        .limit(1)
        .single();

      if (!agentProfile?.auth_user_id) {
        console.error("[handleCallUnit] No agent with auth_user_id found for unit", unit.id);
        toast.warning("Aucun agent lié à cette unité — appel direct Agora");
        // Fallback: direct call without edge function (old behavior)
        const unitCall: SOSCall = {
          id: `UNIT-${unit.id}-${Date.now()}`,
          citizenName: `${unit.callsign} — ${unit.agentName}`,
          citizenAge: 0, phone: "",
          lat: unit.lat, lng: unit.lng,
          type: type === "video" ? "video" : "audio",
          timestamp: new Date(),
          bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
        };
        multiCall.startLine(unitCall, { category: "field", withVideo: type === "video" });
        setAnsweredCallIds(prev => new Set(prev).add(unitCall.id));
        return;
      }

      // Call the edge function to initiate call + signal the mobile
      const { data, error } = await supabase.functions.invoke("call-rescuer", {
        body: { target_user_id: agentProfile.auth_user_id, call_type: type },
      });

      if (error || !data?.channel_name) {
        console.error("[handleCallUnit] Edge function error:", error || data?.error);
        toast.error("Impossible d'initier l'appel vers le secouriste");
        return;
      }

      // Start the Agora line on the dashboard side
      const unitCall: SOSCall = {
        id: data.channel_name,
        citizenName: data.target_name || `${unit.callsign} — ${unit.agentName}`,
        citizenAge: 0, phone: "",
        lat: unit.lat, lng: unit.lng,
        type: type === "video" ? "video" : "audio",
        timestamp: new Date(),
        bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
      };
      multiCall.startLine(unitCall, { category: "field", withVideo: type === "video" });
      setAnsweredCallIds(prev => new Set(prev).add(unitCall.id));

      console.log(`[handleCallUnit] Call initiated to ${data.target_name} on channel ${data.channel_name}`);
      toast.success(`Appel ${type} lancé vers ${data.target_name || unit.callsign}`);
    } catch (err) {
      console.error("[handleCallUnit] Unexpected error:", err);
      toast.error("Erreur inattendue lors de l'appel");
    }
  }, [multiCall, operator]);

  /** Call an operator — does NOT join Agora, just sends ringing signal */
  const handleCallOperator = useCallback(async (operatorId: string, name: string, type: "audio" | "video") => {
    const callerName = operator ? `${operator.firstName} ${operator.lastName}` : "Opérateur";
    await operatorCalls.callOperator(operatorId, callerName, type, name);
  }, [operatorCalls, operator]);

  /** Answer incoming operator call — join Agora now */
  const handleAnswerOperatorCall = useCallback(async (callId: string, channelName: string, type: "audio" | "video") => {
    // Debounce: prevent double-click
    if (answeringCallsRef.current.has(callId)) return;
    answeringCallsRef.current.add(callId);

    try {
      await operatorCalls.answerCall(callId);

      const opCall: SOSCall = {
        id: channelName,
        citizenName: operatorCalls.incomingCall?.caller_name || "Opérateur",
        citizenAge: 0, phone: "",
        lat: 0, lng: 0,
        type,
        timestamp: new Date(),
        bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
      };
      const lineId = await multiCall.startLine(opCall, { category: "internal", withVideo: type === "video" });
      if (lineId) {
        setOperatorCallMap(prev => new Map(prev).set(lineId, callId));
      }
    } finally {
      answeringCallsRef.current.delete(callId);
    }
  }, [multiCall, operatorCalls]);

  const handleRejectOperatorCall = useCallback(async (callId: string) => {
    await operatorCalls.rejectCall(callId);
  }, [operatorCalls]);

  const handleCancelOutgoingCall = useCallback(async () => {
    await operatorCalls.cancelOutgoingCall();
  }, [operatorCalls]);

  /** Answer incoming internal call — join Agora (claiming already done by GlobalTerminal) */
  const handleAnswerInternalCall = useCallback(async (_callId: string, channelName: string, hasVideo: boolean) => {
    const intCall: SOSCall = {
      id: channelName,
      citizenName: "Agent terrain",
      citizenAge: 0, phone: "",
      lat: 0, lng: 0,
      type: hasVideo ? "video" : "audio",
      timestamp: new Date(),
      bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
    };
    multiCall.startLine(intCall, { category: "internal", withVideo: hasVideo });
  }, [multiCall]);

  /** Open transfer dialog — only for non-internal calls */
  const handleOpenTransfer = useCallback(() => {
    if (!multiCall.activeLine) return;
    if (multiCall.activeLine.category === "internal") {
      toast.warning("Les appels internes ne peuvent pas être transférés");
      return;
    }
    setTransferDialogOpen(true);
  }, [multiCall.activeLine]);

  /** Execute transfer */
  const handleTransferCall = useCallback(async (operatorId: string, operatorName: string, notes: string) => {
    if (!multiCall.activeLine || !operator) return;

    const activeLine = multiCall.activeLine;
    const call = activeLine.call;

    await multiCall.holdLine(activeLine.id);

    const transferData = await callTransfer.initiateTransfer({
      toOperatorId: operatorId,
      callId: call.id,
      callType: call.type || "audio",
      channelName: call.id,
      notes,
      contextData: {
        callerName: call.citizenName,
        callerPhone: call.phone,
        incidentType: call.type,
        priority: "high",
        fromOperator: `${operator.firstName} ${operator.lastName}`,
        lineId: activeLine.id,
      },
    });

    if (transferData) {
      toast.info(`Transfert en attente — ${operatorName} doit accepter...`);
    }
  }, [multiCall, operator, callTransfer]);

  /** Accept incoming transfer */
  const handleAcceptTransfer = useCallback(async (transferId: string) => {
    const transfer = await callTransfer.acceptTransfer(transferId);
    if (!transfer) return;

    const context = transfer.context_data || {};
    const transferCall: SOSCall = {
      id: transfer.channel_name || `TRANSFER-${Date.now()}`,
      citizenName: context.callerName || "Appel transféré",
      citizenAge: 0,
      phone: context.callerPhone || "",
      lat: 0, lng: 0,
      type: (transfer.call_type || "audio") as any,
      timestamp: new Date(),
      bloodType: "", emergencyContact: "", medicalHistory: [], spamScore: 0, status: "triaged",
    };
    multiCall.startLine(transferCall, { category: "sos" });
    setAnsweredCallIds(prev => new Set(prev).add(transferCall.id));
    toast.success("Transfert accepté — appel en cours");
  }, [callTransfer, multiCall]);

  const handleRejectTransfer = useCallback(async (transferId: string) => {
    await callTransfer.rejectTransfer(transferId);
    toast.info("Transfert refusé");
  }, [callTransfer]);

  /** Hang up — also end operator call record if applicable. Debounced. */
  const handleEndLine = useCallback(async (lineId: string) => {
    // Debounce: prevent double-click double-hangup
    if (endingLinesRef.current.has(lineId)) return;
    endingLinesRef.current.add(lineId);

    const line = multiCall.lines.find(l => l.id === lineId);
    if (line) {
      setAnsweredCallIds(prev => { const n = new Set(prev); n.delete(line.call.id); return n; });

      // 1. Mark call_queue as completed FIRST (prevents auto_assign_queue from redistributing)
      const queueEntry = callQueue.queue.find(
        q => q.channel_name === line.channelName && q.assigned_operator_id === operator?.id
      );
      if (queueEntry) {
        await callQueue.markCompleted.mutateAsync(queueEntry.id);
      }

      // 2. Explicitly close the incident as a safety net (trigger should also handle this)
      if (line.channelName) {
        await supabase.from("incidents").update({
          status: "ended" as any,
          ended_by: "operator_hangup",
          updated_at: new Date().toISOString(),
        }).eq("reference", line.channelName).in("status", ["new", "pending", "in_progress"] as any);
      }

      // 3. Fetch the real answered_at from call_history for accurate duration
      const { data: callRecord } = await supabase.from("call_history")
        .select("answered_at, status")
        .eq("channel_name", line.call.id)
        .in("status", ["active", "ringing"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const now = new Date().toISOString();
      const wasAnswered = !!callRecord?.answered_at;
      const durationSeconds = wasAnswered
        ? Math.floor((Date.now() - new Date(callRecord.answered_at).getTime()) / 1000)
        : 0;

      // 4. Finally update call_history — this fires on_call_history_status_change trigger
      await supabase.from("call_history").update({
        status: (wasAnswered ? "completed" : "missed") as any,
        ended_at: now,
        ended_by: "operator",
        duration_seconds: wasAnswered ? durationSeconds : null,
      }).eq("channel_name", line.call.id).in("status", ["active", "ringing"]);
    }

    const operatorCallId = operatorCallMap.get(lineId);
    if (operatorCallId) {
      await operatorCalls.endCall(operatorCallId);
      setOperatorCallMap(prev => { const n = new Map(prev); n.delete(lineId); return n; });
    }

    multiCall.endLine(lineId);

    const remainingLines = multiCall.lines.filter(l => l.id !== lineId && l.status !== "ended");
    if (operator && remainingLines.length === 0) {
      await supabase.from("users_directory").update({
        is_on_call: false,
        active_call_id: null,
      } as any).eq("id", operator.id);
    }
    endingLinesRef.current.delete(lineId);
  }, [multiCall, operatorCallMap, operatorCalls, operator, callQueue, dbIncidents]);

  // === beforeunload: cleanup is_on_call when browser closes ===
  useEffect(() => {
    const handler = () => {
      if (operator?.id && multiCall.isOnCall) {
        try {
          supabase.from("users_directory").update({ is_on_call: false, active_call_id: null } as any).eq("id", operator.id);
        } catch {}
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [operator?.id, multiCall.isOnCall]);

  const handleHangUp = useCallback((callId?: string) => {
    if (callId) {
      const line = multiCall.lines.find(l => l.call.id === callId);
      if (line) {
        handleEndLine(line.id);
        return;
      }
    }
    if (multiCall.activeLine) {
      handleEndLine(multiCall.activeLine.id);
    }
  }, [multiCall, handleEndLine]);

  // === Watch call_history status changes (citizen hangs up / rejects) ===
  // Two listeners: one filtered by operator_id (outgoing/internal), one unfiltered
  // matching active channel names (incoming SOS where operator_id may be null).
  useEffect(() => {
    if (!operator?.id) return;

    const activeChannels = new Set(multiCall.lines.map(l => l.call.id));

    const channel = supabase
      .channel("call-status-watch-" + operator.id)
      // Listen for calls assigned to this operator
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'call_history',
        filter: `operator_id=eq.${operator.id}`,
      }, (payload: any) => {
        handleCallHistoryUpdate(payload, activeChannels);
      })
      // Listen broadly for all call_history updates (catches incoming SOS
      // where operator_id is null until answered)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'call_history',
      }, (payload: any) => {
        const channelName = payload.new?.channel_name;
        // Only process if it's one of our active lines and wasn't already handled above
        if (channelName && activeChannels.has(channelName) && payload.new?.operator_id !== operator.id) {
          handleCallHistoryUpdate(payload, activeChannels);
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };

    function handleCallHistoryUpdate(payload: any, channels: Set<string>) {
      const newStatus = payload.new?.status;
      const channelName = payload.new?.channel_name;
      const callType = payload.new?.call_type;

      if (!channelName || !(newStatus === 'completed' || newStatus === 'missed' || newStatus === 'failed')) return;

      const line = multiCall.lines.find(l => l.call.id === channelName);
      if (!line) return;

      if (callType === 'outgoing') {
        toast.info(newStatus === 'missed' ? '📵 Appel rejeté par le citoyen' : '📞 Appel terminé par le citoyen');
      } else if (callType === 'internal') {
        toast.info('📞 Appel interne terminé par l\'appelant');
      } else if (callType === 'incoming') {
        toast.info('📵 Le citoyen a raccroché');
      }
      handleEndLine(line.id);
    }
  }, [operator?.id, multiCall.lines, handleEndLine]);

  // === Listen for pending call answers from GlobalIncomingCallsTerminal ===
  useEffect(() => {
    const consumePendingSOS = (detail?: PendingSOSAnswerPayload | null) => {
      const stored = sessionStorage.getItem("pending-answer-sos");
      let payload = detail ?? null;

      if (!payload && stored) {
        try {
          payload = JSON.parse(stored) as PendingSOSAnswerPayload;
        } catch {
          payload = { channelName: stored };
        }
      }

      if (!payload?.channelName) return;

      sessionStorage.removeItem("pending-answer-sos");

      const incident = dbIncidents.find((item) => item.id === payload?.incidentId) ?? dbIncidents.find((item) => item.reference === payload.channelName);
      const queueEntry = displayQueue.find((entry) => entry.channel_name === payload?.channelName);
      handlePickUpRef.current?.(buildSOSCallFromSources(payload.channelName, incident, queueEntry, payload), true);
    };

    const consumePendingInternal = () => {
      const stored = sessionStorage.getItem("pending-answer-internal");
      if (!stored) return;

      sessionStorage.removeItem("pending-answer-internal");
      try {
        const { callId, channelName, hasVideo } = JSON.parse(stored);
        handleAnswerInternalCall(callId, channelName, hasVideo);
      } catch {}
    };

    const consumePendingOperator = () => {
      const stored = sessionStorage.getItem("pending-answer-operator");
      if (!stored) return;

      sessionStorage.removeItem("pending-answer-operator");
      try {
        const { callId, channelName, type } = JSON.parse(stored);
        handleAnswerOperatorCall(callId, channelName, type);
      } catch {}
    };

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail?.type) return;

      if (detail.type === "sos") {
        consumePendingSOS(detail as PendingSOSAnswerPayload);
      }

      if (detail.type === "internal") {
        consumePendingInternal();
      }

      if (detail.type === "operator") {
        consumePendingOperator();
      }
    };

    consumePendingSOS();
    consumePendingInternal();
    consumePendingOperator();

    window.addEventListener("pending-call-answered", handler);
    return () => window.removeEventListener("pending-call-answered", handler);
  }, [dbIncidents, displayQueue, handleAnswerInternalCall, handleAnswerOperatorCall]);

  const handlePickUpFromCallCenter = useCallback(async (call: SOSCall, alreadyClaimed = false) => {
    // Debounce: prevent double-click pickup
    if (answeringCallsRef.current.has(call.id)) return;
    answeringCallsRef.current.add(call.id);
    try {
    // Skip atomic claim if already claimed by GlobalIncomingCallsTerminal
    if (!alreadyClaimed) {
      // Use the atomic RPC to claim call_queue + incident in one transaction
      const { data: claimRaw, error: claimErr } = await supabase.rpc("claim_incoming_call", {
        p_channel_name: call.id,
      });
      const claimResult = claimRaw as { success?: boolean; error?: string } | null;

      if (claimErr || !claimResult?.success) {
        const errMsg = claimResult?.error === "already_taken"
          ? "⚠️ Cet appel a déjà été pris par un autre opérateur"
          : claimResult?.error === "operator_not_found"
          ? "⚠️ Opérateur non trouvé"
          : "⚠️ Impossible de prendre cet appel";
        toast.warning(errMsg);
        answeringCallsRef.current.delete(call.id);
        return;
      }
    }

    // Optimistically remove from displayQueue before Agora starts
    setExternalTerminatedChannels((prev) => {
      if (prev.has(call.id)) return prev;
      const next = new Set(prev);
      next.add(call.id);
      return next;
    });

    const lineId = await multiCall.startLine(call, { category: "sos" });
    setSelectedCall(call);
    setAnsweredCallIds(prev => new Set(prev).add(call.id));

    // Auto-redirect vers le module Dispatch : la mini-carte du panneau de détail
    // affiche directement la position de l'appelant (zoom 16) — plus besoin de zoomer le radar.
    setActiveModule("dispatch");

    if (operator) {
      await supabase.from("users_directory").update({
        is_on_call: true,
        active_call_id: call.id,
      } as any).eq("id", operator.id);
    }

    const incident = dbIncidents.find(i => i.reference === call.id);

    // Try to UPDATE existing "ringing" or "active" call_history record (created by mobile app)
    // instead of inserting a duplicate. Mobile may have already transitioned to "active".
    const { data: existingCall } = await supabase
      .from("call_history")
      .select("id, status")
      .eq("channel_name", call.id)
      .in("status", ["ringing", "active"] as any)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingCall) {
      await supabase.from("call_history").update({
        status: "active" as any,
        operator_id: operator?.id || null,
        answered_at: new Date().toISOString(),
        has_video: call.type === "video",
      }).eq("id", existingCall.id);
    } else {
      await supabase.from("call_history").insert({
        channel_name: call.id,
        caller_name: call.citizenName,
        caller_phone: call.phone,
        caller_lat: call.lat || null,
        caller_lng: call.lng || null,
        call_type: "incoming" as const,
        status: "active" as const,
        has_video: call.type === "video",
        operator_id: operator?.id || null,
        incident_id: incident?.id || null,
        citizen_id: incident?.citizen_id || null,
        commune: incident?.commune || null,
        ville: incident?.ville || "Kinshasa",
        province: incident?.province || "Kinshasa",
        answered_at: new Date().toISOString(),
      });
    }

    // Queue already claimed atomically above — no need for markAnswered
    } finally {
      answeringCallsRef.current.delete(call.id);
    }
  }, [multiCall, operator, dbIncidents]);

  // Keep the ref always pointing to the latest version
  handlePickUpRef.current = handlePickUpFromCallCenter;

  const handleToggleVideo = useCallback(async () => {
    if (multiCall.activeLine) {
      await multiCall.toggleVideo(multiCall.activeLine.id);
    }
  }, [multiCall]);

  const handleSelectCall = useCallback((call: SOSCall) => {
    setSelectedCall(call);
    setActiveModule("dispatch");
  }, []);

  // ── Auto-rotation : quand la mission terrain est terminée OU le patient transféré à l'hôpital,
  //    le secouriste est libéré et l'opérateur peut basculer vers la prochaine alerte.
  //    On ne déclenche QUE sur une transition (statut devient libérateur PENDANT le suivi),
  //    pas à l'ouverture d'une intervention déjà clôturée — sinon impossible de consulter
  //    le dossier d'une intervention résolue / patient à l'hôpital.
  const lastSelectedCallIdRef = useRef<string | null>(null);
  const initialStatusRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedCall) {
      lastSelectedCallIdRef.current = null;
      initialStatusRef.current = null;
      return;
    }
    const currentIncident = dbIncidents.find(i => i.reference === selectedCall.id);
    if (!currentIncident) return;

    const releaseStatuses = ["resolved", "ended", "completed", "cancelled", "archived", "arrived_hospital"];

    // Nouvelle sélection : on mémorise le statut initial et on NE déclenche PAS l'auto-rotation
    if (lastSelectedCallIdRef.current !== selectedCall.id) {
      lastSelectedCallIdRef.current = selectedCall.id;
      initialStatusRef.current = currentIncident.status;
      return;
    }

    // Si le statut était déjà libérateur à l'ouverture, on laisse l'opérateur consulter le dossier
    if (initialStatusRef.current && releaseStatuses.includes(initialStatusRef.current)) return;

    if (!releaseStatuses.includes(currentIncident.status)) return;

    // Transition détectée : libérer et chercher la prochaine alerte
    const nextCall = displayQueueSOSCalls.find(c => c.id !== selectedCall.id);
    if (nextCall) {
      setSelectedCall(nextCall);
      const reason = ["en_route_hospital", "arrived_hospital"].includes(currentIncident.status)
        ? "Patient transféré à l'hôpital"
        : "Mission terminée";
      toast.info(`${reason} — Nouvelle alerte : ${nextCall.citizenName || nextCall.id}`);
    } else {
      // Pas de prochaine alerte : on RESTE sur le dispatch pour continuer le suivi
      // (timeline hôpital, PEC patient, etc.). On notifie simplement la libération.
      toast.success("Secouriste libéré — Suivi de l'intervention en cours");
    }
  }, [selectedCall, dbIncidents, displayQueueSOSCalls, activeModule]);

  const handleNotificationNavigate = useCallback((module: string) => {
    setActiveModule(module as ModuleId);
    setNotificationsOpen(false);
  }, []);

  const handleViewStructureOnRadar = useCallback((structure: any) => {
    setFocusedStructure(structure);
    setActiveModule("radar");
  }, []);

  const handleLocateUnit = useCallback((unit: any) => {
    setFlyToTarget({ lng: unit.lng, lat: unit.lat, zoom: 15 });
    setActiveModule("radar");
    setTimeout(() => setFlyToTarget(null), 2000);
  }, []);

  const handleNavigateModule = useCallback((module: string, id?: string) => {
    setActiveModule(module as ModuleId);
  }, []);

  const pendingCallsCount = useMemo(() =>
    displayQueue.filter(e => e.status === "waiting" || e.status === "assigned").length,
    [displayQueue]
  );

  const hasCriticalCalls = displayQueueStats.criticalWaiting > 0;

  const oldestWaitLabel = useMemo(() => {
    if (displayQueueStats.totalWaiting === 0) return undefined;
    const s = displayQueueStats.longestWaitSeconds;
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m`;
  }, [displayQueueStats]);

  const renderModule = () => {
    switch (activeModule) {
      case "radar":
        return <RadarModule units={legacyUnitsWithGPS} sosCalls={displayQueueSOSCalls} structures={legacyStructures} signalements={dbSignalements} incidents={dbIncidents} activeRescuers={activeRescuers} onSelectCall={handleSelectCall} onNavigateModule={handleNavigateModule} onCallUnit={handleCallUnit} onLocateUnit={handleLocateUnit} focusedStructure={focusedStructure} onClearFocus={() => setFocusedStructure(null)} flyToTarget={flyToTarget} resetKey={radarResetKey} />;
      case "callcenter":
        return <CallCenterModule calls={displayQueueSOSCalls} units={legacyUnits} onSelectCall={handleSelectCall} activeCall={activeCall} onPickUp={handlePickUpFromCallCenter} onHangUp={handleHangUp} isOperatorOnCall={multiCall.isOnCall} onOpenOperators={() => setActiveModule("team")} activeLines={multiCall.lines} queueEntries={displayQueue} queueStats={displayQueueStats} operatorId={operator?.id ?? null} onCallCitizen={handleCallCitizen} onOpenIntervention={(ref) => { const inc = dbIncidents.find(i => i.reference === ref); if (inc) { const call = incidentToSOSCall(inc); if (call) { setSelectedCall(call); setActiveModule("dispatch"); } } }} />;
      case "dispatch":
        return <DispatchModule selectedCall={selectedCall} units={legacyUnits} onOutboundCall={handleOutboundCall} onBack={() => setActiveModule("callcenter")} />;
      case "fleet":
        return <FleetModule units={legacyUnits} onLocateUnit={handleLocateUnit} onCallUnit={handleCallUnit} />;
      case "personnel":
        return <PersonnelModule />;
      case "structures":
        return <StructuresModule onViewOnRadar={handleViewStructureOnRadar} />;
      case "directory":
        return <UsersDirectoryModule onCallCitizen={(phone, name, authUserId) => {
          if (authUserId) {
            handleCallCitizen(authUserId, name, phone);
          } else {
            handleOutboundCall(phone, name);
          }
        }} onLocateOnRadar={(lat, lng) => {
          setFlyToTarget({ lng, lat, zoom: 16 });
          setActiveModule("radar");
          setTimeout(() => setFlyToTarget(null), 3000);
        }} />;
      case "signalements":
        return <SignalementsModule />;
      case "citizen-notifications":
        return <CitizenNotificationsModule />;
      case "call-history":
        return <CallHistoryModule />;
      case "analytics":
        return <AnalyticsModule />;
      case "sos-config":
        return <SOSQuestionsManager />;
      case "zones-config":
        return <ZoneManagementModule />;
      case "team":
        return (
          <OperatorPanel
            open={true}
            onClose={() => setActiveModule("radar")}
            onCallOperator={handleCallOperator}
            onTransferCall={(opId, name) => {
              handleTransferCall(opId, name, "");
            }}
            activeCallId={multiCall.activeLine?.call.id}
            currentUserId={operator?.id}
            fullScreen
          />
        );
      case "dhis2-sync":
        return <InteroperabilityModule />;
      case "sip-config":
        return <SipConfigPanel />;
      default:
        return <RadarModule units={legacyUnitsWithGPS} sosCalls={displayQueueSOSCalls} structures={legacyStructures} signalements={dbSignalements} incidents={dbIncidents} activeRescuers={activeRescuers} onSelectCall={handleSelectCall} onNavigateModule={handleNavigateModule} onCallUnit={handleCallUnit} onLocateUnit={handleLocateUnit} focusedStructure={focusedStructure} onClearFocus={() => setFocusedStructure(null)} flyToTarget={flyToTarget} resetKey={radarResetKey} />;
    }
  };

  // Role guard: only allowed roles can access the dashboard (after all hooks)
  if (!authLoading && operator && !ALLOWED_DASHBOARD_ROLES.includes(operator.role)) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background text-foreground">
        <div className="text-center space-y-4 p-8">
          <h1 className="text-2xl font-bold text-destructive">Accès refusé</h1>
          <p className="text-muted-foreground">Votre rôle ({operator.role}) ne vous autorise pas à accéder au tableau de bord opérateur.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      {/* IncomingCallsNotificationStack is now rendered globally by GlobalIncomingCallsTerminal */}

      {/* Outgoing operator call overlay */}
      {operatorCalls.outgoingCall && operatorCalls.outgoingCall.status === "ringing" && (
        <OutgoingCallOverlay
          call={operatorCalls.outgoingCall}
          onCancel={handleCancelOutgoingCall}
        />
      )}

      {/* Incoming transfer overlay */}
      {callTransfer.incomingTransfer && (
        <IncomingTransferOverlay
          transfer={callTransfer.incomingTransfer}
          onAccept={handleAcceptTransfer}
          onReject={handleRejectTransfer}
        />
      )}

      {/* Transfer dialog */}
      <TransferCallDialog
        open={transferDialogOpen}
        onClose={() => setTransferDialogOpen(false)}
        onTransfer={handleTransferCall}
        currentUserId={operator?.id}
        callerName={activeCall?.citizenName}
        callerOperatorId={
          multiCall.activeLine
            ? (() => {
                const lineId = multiCall.activeLine.id;
                const opCallId = operatorCallMap.get(lineId);
                if (opCallId && operatorCalls.incomingCall?.id === opCallId) {
                  return operatorCalls.incomingCall.caller_profile_id;
                }
                return undefined;
              })()
            : undefined
        }
      />

      {/* Video call panel — shown when active line has video */}
      {showVideoPanel && multiCall.activeLine && (
      <VideoCallPanel
          line={multiCall.activeLine}
          onHangUp={handleHangUp}
          onCloseVideo={() => {
            if (multiCall.activeLine) multiCall.toggleVideo(multiCall.activeLine.id);
          }}
          onToggleMute={(id) => multiCall.toggleMute(id)}
          onToggleVideo={(id) => multiCall.toggleVideo(id)}
          playLocalVideo={multiCall.playLocalVideo}
          playRemoteVideo={multiCall.playRemoteVideo}
          onSetRemoteAudio={multiCall.setRemoteAudioEnabled}
        />
      )}

      {/* Fullscreen audio call */}
      {fullscreenCall && multiCall.activeLine && !showVideoPanel && (
        <FullscreenCallPanel
          line={multiCall.activeLine}
          onClose={() => setFullscreenCall(false)}
          onHoldLine={multiCall.holdLine}
          onResumeLine={multiCall.resumeLine}
          onEndLine={(lineId) => {
            handleEndLine(lineId);
            setFullscreenCall(false);
          }}
          onToggleRecording={multiCall.toggleRecording}
          onToggleMute={multiCall.toggleMute}
          onTransfer={handleOpenTransfer}
        />
      )}

      <NotificationCenter open={notificationsOpen} onClose={() => setNotificationsOpen(false)} onNavigate={handleNotificationNavigate} activeCall={activeCall} />

      <OperationalSidebar activeModule={activeModule} onModuleChange={handleModuleChange} collapsed={sidebarCollapsed} onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)} pendingCalls={pendingCallsCount} hasCriticalCalls={hasCriticalCalls} oldestWaitLabel={oldestWaitLabel} onOpenNotifications={() => setNotificationsOpen(true)} unreadNotifications={4} />
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <KPIStrip />
        <GlobalCallAlertBanner
          queue={displayQueue}
          stats={displayQueueStats}
          onViewQueue={() => setActiveModule("callcenter")}
          onPickUpNext={() => {
            const nextAssignedToMe = displayQueue.find(
              (entry) => entry.status === "assigned" && (entry.assigned_operator_id === operator?.id || entry.assigned_operator_id === operator?.userId)
            );
            const nextWaiting = displayQueue.find((entry) => entry.status === "waiting");
            const nextActionable = nextAssignedToMe ?? nextWaiting;

            if (nextActionable) {
              const incident = dbIncidents.find(i => i.reference === nextActionable.channel_name);
              handlePickUpFromCallCenter(buildSOSCallFromSources(nextActionable.channel_name, incident, nextActionable));
            }
          }}
        />
        <SipActiveCallBar />
        <div className="flex-1 flex min-h-0">
          <div className="flex-1 overflow-auto"><Suspense fallback={<LazyFallback />}>{renderModule()}</Suspense></div>
          {transcriptionOpen && multiCall.activeLine && !fullscreenCall && (
            <TranscriptionPanel
              callId={multiCall.activeLine.call.id}
              callerName={multiCall.activeLine.call.citizenName}
              operatorName={operator ? `${operator.firstName} ${operator.lastName}` : "Opérateur"}
              operatorId={operator?.id}
              remoteUsers={multiCall.activeLine.remoteUsers}
              onClose={() => setTranscriptionOpen(false)}
              expanded={transcriptionExpanded}
              onToggleExpand={() => setTranscriptionExpanded(prev => !prev)}
            />
          )}
        </div>
      </main>

      {/* Floating call widget */}
      {multiCall.lines.length > 0 && !showVideoPanel && !fullscreenCall && (
        <FloatingCallWidget
          lines={multiCall.lines}
          activeLine={multiCall.activeLine}
          onHoldLine={multiCall.holdLine}
          onResumeLine={multiCall.resumeLine}
          onEndLine={handleEndLine}
          onToggleRecording={multiCall.toggleRecording}
          onToggleMute={multiCall.toggleMute}
          onToggleVideo={handleToggleVideo}
          onTransfer={handleOpenTransfer}
          onToggleTranscription={() => setTranscriptionOpen(prev => !prev)}
          isTranscribing={transcriptionOpen}
          onFullscreen={() => setFullscreenCall(true)}
        />
      )}

      {/* Quick queue peek — mini file d'attente en bas à droite */}
      <QuickQueuePeek
        queue={displayQueue}
        onPickUp={(entry) => {
          const incident = dbIncidents.find(i => i.reference === entry.channel_name);
          handlePickUpFromCallCenter(buildSOSCallFromSources(entry.channel_name, incident, entry));
        }}
      />
    </div>
  );
};

export default Index;
