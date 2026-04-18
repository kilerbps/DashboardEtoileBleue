/**
 * DispatchModule — Écran de commandement enrichi
 * ETA réel Mapbox, commentaires dynamiques, briefing copiable, multi-unités
 */

import { useState, useCallback, useRef, useEffect } from "react";
import { HospitalFullDossier } from "./HospitalFullDossier";
import { CitizenDossier } from "./CitizenDossier";
import { HospitalRefusalDialog } from "./HospitalRefusalDialog";
import { supabase } from "@/integrations/supabase/client";
import {
  type SOSCall, type Unit, type Structure,
  type UrgencyCategory,
  urgencyCategoryLabels, structureTypeLabels,
} from "@/types/models";
import { haversineDistance } from "@/lib/geo";
import {
  Navigation, MapPin, Clock, Send, AlertCircle, CheckCircle, Radio,
  ArrowRight, FileText, MessageSquare, Building2, ChevronDown,
  Copy, Activity, Zap, Info, TrendingUp, Shield, Heart, Thermometer,
  Stethoscope, Ambulance, User, ClipboardList,
} from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { DispatchMapbox, type RouteInfo, type MapUnit } from "./DispatchMapbox";
import { CopyableCoordinates } from "./CopyableCoordinates";
import {
  useStructures, useCreateDispatch, useUpdateIncident, useUpdateUnit,
} from "@/hooks/useSupabaseData";
import { getMapboxAccessToken } from "@/config/mapbox";

const MAPBOX_TOKEN = getMapboxAccessToken();

interface DispatchModuleProps {
  selectedCall: SOSCall | null;
  units: Unit[];
  onOutboundCall?: (phone: string, name: string) => void;
  onBack?: () => void;
}

type InterventionPhase = "idle" | "selecting" | "deployed" | "en_route" | "on_scene" | "en_route_hospital" | "arrived_hospital" | "mission_end" | "resolved";

const unitColorMap: Record<string, string> = { police: "text-police", pompier: "text-pompier", medical: "text-medical" };
const unitBgMap: Record<string, string> = { police: "bg-police/10", pompier: "bg-pompier/10", medical: "bg-medical/10" };

const phaseLabels: Record<InterventionPhase, string> = {
  idle: "En attente", selecting: "Sélection", deployed: "Déployée",
  en_route: "En route", on_scene: "Sur zone",
  en_route_hospital: "En route vers hôpital", arrived_hospital: "Arrivé à l'hôpital",
  mission_end: "Fin de mission", resolved: "Résolu",
};

const PHASE_ORDER: InterventionPhase[] = [
  "idle", "selecting", "deployed", "en_route", "on_scene",
  "en_route_hospital", "arrived_hospital", "mission_end", "resolved",
];

const NON_BUSY_DISPATCH_STATUSES = ["completed", "cancelled", "mission_end", "arrived_hospital"] as const;

interface TimelineEvent {
  time: Date;
  label: string;
  detail?: string;
  status: "done" | "active" | "pending";
  isFieldEvent?: boolean;
  eventType?: string;
}

/** Génère un commentaire d'aide à la décision basé sur les données trafic */
function getDecisionComment(
  unit: { callsign: string; distance: number; eta: number },
  realEta: number | null,
  congestion: string[] | undefined,
  isClosest: boolean,
  isFastest: boolean,
): { text: string; icon: React.ReactNode; color: string } | null {
  if (!realEta) return null;

  const heavyPct = congestion?.length
    ? Math.round((congestion.filter(c => c === "heavy" || c === "severe").length / congestion.length) * 100)
    : 0;

  if (isFastest && isClosest) {
    return { text: "Recommandée — Meilleur rapport distance/temps", icon: <Zap className="w-2.5 h-2.5" />, color: "text-success" };
  }
  if (isFastest) {
    return { text: "Route la plus rapide malgré la distance", icon: <TrendingUp className="w-2.5 h-2.5" />, color: "text-primary" };
  }
  if (heavyPct > 40) {
    return { text: `Trafic dense (${heavyPct}% congestion) — envisager alternative`, icon: <AlertCircle className="w-2.5 h-2.5" />, color: "text-warning" };
  }
  if (isClosest && realEta > unit.eta * 1.5) {
    return { text: "La plus proche mais ETA élevé dû au trafic", icon: <Info className="w-2.5 h-2.5" />, color: "text-muted-foreground" };
  }
  if (heavyPct === 0 && congestion && congestion.length > 0) {
    return { text: "Conditions de trafic fluides", icon: <Shield className="w-2.5 h-2.5" />, color: "text-success" };
  }
  return null;
}

export function DispatchModule({ selectedCall, units, onOutboundCall, onBack }: DispatchModuleProps) {
  const [deployedUnit, setDeployedUnit] = useState<string | null>(null);
  const [deployedUnitId, setDeployedUnitId] = useState<string | null>(null);
  const [previewUnitId, setPreviewUnitId] = useState<string | null>(null);
  const [phase, setPhase] = useState<InterventionPhase>("selecting");
  const [operatorNotes, setOperatorNotes] = useState("");
  const [notesList, setNotesList] = useState<{ time: Date; text: string }[]>([]);
  const [closingReport, setClosingReport] = useState("");
  const [urgencyType, setUrgencyType] = useState<UrgencyCategory | "">("");
  const [selectedStructure, setSelectedStructure] = useState<any | null>(null);
  const [hospitalPathTaken, setHospitalPathTaken] = useState(false);
  const [showUrgencyDropdown, setShowUrgencyDropdown] = useState(false);
  const [activeTab, setActiveTab] = useState<"units" | "structures">("units");
  const [assigningStructure, setAssigningStructure] = useState(false);
  const [structureAssigned, setStructureAssigned] = useState(false);
  const [hospitalData, setHospitalData] = useState<Record<string, any> | null>(null);
  const [hospitalStatus, setHospitalStatus] = useState<string | null>(null);
  const [hospitalNotes, setHospitalNotes] = useState<string | null>(null);
  const [hospitalRespondedAt, setHospitalRespondedAt] = useState<string | null>(null);
  const [activeDispatchId, setActiveDispatchId] = useState<string | null>(null);
  const [showCitizenDossier, setShowCitizenDossier] = useState(false);
  const [showRefusalDialog, setShowRefusalDialog] = useState(false);
  const [acknowledgedRefusalAt, setAcknowledgedRefusalAt] = useState<string | null>(null);

  // Real ETA data from Mapbox per unit
  const [unitRouteData, setUnitRouteData] = useState<Record<string, RouteInfo[]>>({});
  const [routesFetchedAt, setRoutesFetchedAt] = useState<Date | null>(null);
  const batchFetchedRef = useRef(false);

  // Reset all local state when switching to a new intervention
  useEffect(() => {
    setDeployedUnit(null);
    setDeployedUnitId(null);
    setPreviewUnitId(null);
    setPhase("selecting");
    setOperatorNotes("");
    setNotesList([]);
    setClosingReport("");
    setUrgencyType("");
    setSelectedStructure(null);
    setAssigningStructure(false);
    setStructureAssigned(false);
    setHospitalData(null);
    setHospitalStatus(null);
    setHospitalNotes(null);
    setHospitalRespondedAt(null);
    setActiveDispatchId(null);
    setShowCitizenDossier(false);
    setShowRefusalDialog(false);
    setAcknowledgedRefusalAt(null);
    setHospitalPathTaken(false);
    setShowUrgencyDropdown(false);
    setActiveTab("units");
    setUnitRouteData({});
    setRoutesFetchedAt(null);
    batchFetchedRef.current = false;
  }, [selectedCall?.id]);

  // ── Detect hospital refusal → open persistent dialog with sound ──
  useEffect(() => {
    if (hospitalStatus !== "refused") return;
    // Avoid re-opening for the same refusal once acknowledged
    if (hospitalRespondedAt && acknowledgedRefusalAt === hospitalRespondedAt) return;
    setShowRefusalDialog(true);
  }, [hospitalStatus, hospitalRespondedAt, acknowledgedRefusalAt]);


  const [incidentUuid, setIncidentUuid] = useState<string | null>(null);
  const unitsRef = useRef(units);
  useEffect(() => { unitsRef.current = units; }, [units]);

  // ── Fetch unit IDs with active dispatches (busy units) ──
  const [busyUnitIds, setBusyUnitIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    const fetchBusyUnits = async () => {
      const { data } = await supabase
        .from("dispatches")
        .select("unit_id")
        .not("status", "in", `(${NON_BUSY_DISPATCH_STATUSES.map(status => `"${status}"`).join(",")})`);
      if (data) {
        setBusyUnitIds(new Set(data.map(d => d.unit_id)));
      }
    };
    fetchBusyUnits();

    // Realtime: refresh busy units when dispatches change
    const channel = supabase
      .channel("busy-units-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatches" }, () => {
        fetchBusyUnits();
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  // ── Realtime: sync phase from mobile dispatch/incident updates ──
  useEffect(() => {
    if (!selectedCall?.id || !incidentUuid) return;

    const advancePhase = (mappedPhase: InterventionPhase) => {
      if (["en_route_hospital", "arrived_hospital", "mission_end"].includes(mappedPhase)) {
        setHospitalPathTaken(true);
      }
      setPhase(prev => PHASE_ORDER.indexOf(mappedPhase) > PHASE_ORDER.indexOf(prev) ? mappedPhase : prev);
    };

    const dispatchStatusToPhase: Record<string, InterventionPhase> = {
      dispatched: "deployed", en_route: "en_route", on_scene: "on_scene",
      en_route_hospital: "en_route_hospital", arrived_hospital: "arrived_hospital",
      mission_end: "mission_end", completed: "resolved",
    };

    const incidentToPhase: Record<string, InterventionPhase> = {
      dispatched: "deployed", en_route: "en_route", arrived: "on_scene",
      in_progress: "on_scene", en_route_hospital: "en_route_hospital",
      arrived_hospital: "arrived_hospital", ended: "mission_end", resolved: "resolved",
    };

    const channelId = `dispatch-sync-${incidentUuid}`;
    const channel = supabase
      .channel(channelId)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "dispatches",
        filter: `incident_id=eq.${incidentUuid}`,
      }, (payload) => {
        const newRow = payload.new as any;
        const mapped = dispatchStatusToPhase[newRow.status];
        if (mapped) {
          advancePhase(mapped);
          if (newRow.status !== "completed") {
            const matchedUnit = unitsRef.current.find(u => u.id === newRow.unit_id);
            if (matchedUnit) {
              setDeployedUnit(matchedUnit.callsign);
              setDeployedUnitId(matchedUnit.id);
            }
          }
        }
        // Capture hospital_data in realtime
        if (newRow.hospital_data && typeof newRow.hospital_data === 'object' && Object.keys(newRow.hospital_data).length > 0) {
          setHospitalData(newRow.hospital_data);
        }
        if (newRow.hospital_status) setHospitalStatus(newRow.hospital_status);
        if (newRow.hospital_notes !== undefined) setHospitalNotes(newRow.hospital_notes);
        if (newRow.hospital_responded_at !== undefined) setHospitalRespondedAt(newRow.hospital_responded_at);
        if (newRow.id) setActiveDispatchId(newRow.id);
      })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "incidents",
        filter: `id=eq.${incidentUuid}`,
      }, (payload) => {
        const newRow = payload.new as any;
        const mapped = incidentToPhase[newRow.status];
        if (mapped) advancePhase(mapped);
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [selectedCall?.id, incidentUuid]);

  // ── Realtime: field events from dispatch_timeline ──
  const [fieldEvents, setFieldEvents] = useState<Array<{
    id: string; event_type: string; title: string; description?: string;
    created_at: string; metadata?: any;
  }>>([]);

  useEffect(() => {
    if (!activeDispatchId && !incidentUuid) return;

    // Fetch existing timeline events
    const fetchTimeline = async () => {
      const query = supabase
        .from("dispatch_timeline")
        .select("id, event_type, title, description, created_at, metadata")
        .order("created_at", { ascending: true });

      if (activeDispatchId) {
        query.eq("dispatch_id", activeDispatchId);
      } else if (incidentUuid) {
        query.eq("incident_id", incidentUuid);
      }

      const { data } = await query;
      if (data) setFieldEvents(data);
    };
    fetchTimeline();

    // Realtime subscription
    const filter = activeDispatchId
      ? `dispatch_id=eq.${activeDispatchId}`
      : `incident_id=eq.${incidentUuid}`;
    const channelId = `field-timeline-${activeDispatchId || incidentUuid}`;
    const channel = supabase
      .channel(channelId)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "dispatch_timeline",
        filter,
      }, (payload) => {
        const newEvt = payload.new as any;
        setFieldEvents(prev => {
          if (prev.some(e => e.id === newEvt.id)) return prev;
          return [...prev, newEvt];
        });
        // Show toast for field events
        const icon = newEvt.event_type === "assessment" ? "🩺"
          : newEvt.event_type === "care_action" ? "💊"
          : newEvt.event_type === "vitals_update" ? "📊"
          : newEvt.event_type === "evacuation_decision" ? "🚑"
          : newEvt.event_type === "patient_handover" ? "🏥"
          : "📋";
        toast.info(`${icon} ${newEvt.title}`, { description: newEvt.description || undefined, duration: 5000 });
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [activeDispatchId, incidentUuid]);

  const { data: dbStructures = [] } = useStructures();
  const createDispatch = useCreateDispatch();
  const updateIncident = useUpdateIncident();
  const updateUnit = useUpdateUnit();

  // ── Load initial dispatch/incident state on mount ──
  useEffect(() => {
    if (!selectedCall?.id) return;
    const loadInitialState = async () => {
      // Find incident by reference
      const { data: incidents } = await supabase
        .from("incidents").select("id, status").eq("reference", selectedCall.id).limit(1);
      const incident = incidents?.[0];
      if (!incident) return;

      setIncidentUuid(incident.id);

      // Check incident status for hospital path
      const incidentToPhase: Record<string, InterventionPhase> = {
        dispatched: "deployed", en_route: "en_route", arrived: "on_scene",
        in_progress: "on_scene", en_route_hospital: "en_route_hospital",
        arrived_hospital: "arrived_hospital", ended: "mission_end", resolved: "resolved",
      };
      const incidentPhase = incidentToPhase[incident.status];
      if (incidentPhase && ["en_route_hospital", "arrived_hospital", "mission_end"].includes(incidentPhase)) {
        setHospitalPathTaken(true);
      }

      // Find active dispatch for this incident
      const { data: dispatches } = await supabase
        .from("dispatches").select("id, unit_id, status, hospital_data, hospital_status, hospital_notes, hospital_responded_at, assigned_structure_name")
        .eq("incident_id", incident.id)
        .order("created_at", { ascending: false }).limit(1);
      const dispatch = dispatches?.[0];

      if (dispatch) {
        setActiveDispatchId(dispatch.id);
        // Load hospital_data if present
        if (dispatch.hospital_data && typeof dispatch.hospital_data === 'object' && Object.keys(dispatch.hospital_data).length > 0) {
          setHospitalData(dispatch.hospital_data as Record<string, any>);
        }
        if (dispatch.hospital_status) setHospitalStatus(dispatch.hospital_status);
        if (dispatch.hospital_notes) setHospitalNotes(dispatch.hospital_notes);
        if (dispatch.hospital_responded_at) setHospitalRespondedAt(dispatch.hospital_responded_at);
        if (dispatch.assigned_structure_name) {
          setSelectedStructure((prev: any) => prev || { name: dispatch.assigned_structure_name });
          setStructureAssigned(true);
        }
        const statusMap: Record<string, InterventionPhase> = {
          dispatched: "deployed", en_route: "en_route",
          on_scene: "on_scene", en_route_hospital: "en_route_hospital",
          arrived_hospital: "arrived_hospital", mission_end: "mission_end",
          completed: "resolved",
        };
        const mappedPhase = statusMap[dispatch.status];
        if (mappedPhase) {
          if (["en_route_hospital", "arrived_hospital", "mission_end"].includes(mappedPhase)) {
            setHospitalPathTaken(true);
          }
          setPhase(mappedPhase);
          const matchedUnit = units.find(u => u.id === dispatch.unit_id);
          if (matchedUnit) {
            setDeployedUnit(matchedUnit.callsign);
            setDeployedUnitId(matchedUnit.id);
          }
        }
      }

      // If dispatch didn't set phase, use incident status
      if (!dispatch && incidentPhase) {
        setPhase(incidentPhase);
      }
    };
    loadInitialState();
  }, [selectedCall?.id, units]);

  // Routes callback from map
  const handleRoutesReady = useCallback((routes: RouteInfo[]) => {
    if (previewUnitId && routes.length > 0) {
      setUnitRouteData(prev => ({ ...prev, [previewUnitId]: routes }));
      setRoutesFetchedAt(new Date());
    }
  }, [previewUnitId]);

  const handleUnitClickFromMap = useCallback((unitId: string) => {
    setPreviewUnitId(prev => prev === unitId ? null : unitId);
  }, []);

  const legacyStructures = dbStructures
    .filter(s => s.is_open)
    .filter(s => s.lat != null && s.lng != null)
    .filter(s => !urgencyType || (s.specialties || []).includes(urgencyType))
    .map(s => ({
      id: s.id, name: s.name, type: s.type as any,
      lat: s.lat!, lng: s.lng!,
      address: s.address, phone: s.phone,
      capacity: s.capacity || 0, availableBeds: s.available_beds || 0,
      operatingHours: s.operating_hours || "24h/24",
      specialties: (s.specialties || []) as UrgencyCategory[],
      equipment: s.equipment || [], isOpen: s.is_open ?? true,
      contactPerson: s.contact_person || "", rating: s.rating || undefined,
      distance: selectedCall ? haversineDistance(selectedCall.lat, selectedCall.lng, s.lat!, s.lng!) : 0,
      eta: selectedCall ? Math.round(haversineDistance(selectedCall.lat, selectedCall.lng, s.lat!, s.lng!) * 4 + 3) : 0,
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 5);

  if (!selectedCall) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <Navigation className="w-10 h-10 text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-xs text-muted-foreground">Aucun signalement sélectionné</p>
          <p className="text-[9px] text-muted-foreground/60 mt-1">Sélectionnez un appel SOS depuis le radar ou le centre d'appels</p>
        </div>
      </div>
    );
  }

  const nearestUnits = units
    .filter(u => u.status !== "hors_ligne")
    .filter(u => !busyUnitIds.has(u.id) || u.id === deployedUnitId)
    .map(u => {
      const hasGPS = u.lat != null && u.lat !== 0 && u.lng != null && u.lng !== 0;
      const distance = hasGPS ? haversineDistance(selectedCall.lat, selectedCall.lng, u.lat, u.lng) : Infinity;
      return {
        ...u,
        hasGPS,
        distance,
        eta: hasGPS ? Math.round(distance * 3.5 + 2) : 0,
      };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 12);

  // All units for map markers
  const allMapUnits: MapUnit[] = units
    .filter(u => u.status !== "hors_ligne" && u.lat && u.lng)
    .map(u => ({ id: u.id, lat: u.lat, lng: u.lng, callsign: u.callsign, type: u.type }));

  // Batch-fetch ETA for top 5 units (not a hook — called imperatively)
  const batchFetchETAs = async () => {
    if (batchFetchedRef.current || !selectedCall) return;
    batchFetchedRef.current = true;
    const top5 = nearestUnits.filter(u => u.hasGPS).slice(0, 5);
    const results: Record<string, RouteInfo[]> = {};
    await Promise.all(top5.map(async u => {
      try {
        const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${u.lng},${u.lat};${selectedCall.lng},${selectedCall.lat}?alternatives=false&geometries=geojson&overview=full&annotations=congestion&access_token=${MAPBOX_TOKEN}`;
        const res = await fetch(url);
        const data = await res.json();
        if (data.routes?.length > 0) {
          results[u.id] = data.routes.map((r: any) => ({
            duration: r.duration, distance: r.distance, geometry: r.geometry,
            congestion: r.legs?.[0]?.annotation?.congestion || [],
          }));
        }
      } catch { /* skip */ }
    }));
    setUnitRouteData(prev => ({ ...prev, ...results }));
    setRoutesFetchedAt(new Date());
  };

  // Trigger batch fetch on first render with units
  if (!batchFetchedRef.current && nearestUnits.some(u => u.hasGPS) && selectedCall) {
    batchFetchETAs();
  }

  // Get real ETA for a unit
  const getRealEta = (unitId: string): number | null => {
    const rd = unitRouteData[unitId];
    if (!rd || rd.length === 0) return null;
    return Math.ceil(rd[0].duration / 60);
  };

  // Find fastest & closest
  const fastestUnitId = nearestUnits.reduce<string | null>((best, u) => {
    const eta = getRealEta(u.id) ?? u.eta;
    const bestEta = best ? (getRealEta(best) ?? nearestUnits.find(n => n.id === best)?.eta ?? 999) : 999;
    return eta < bestEta ? u.id : best;
  }, null);

  // Briefing copy
  const handleCopyBriefing = () => {
    const previewUnit = previewUnitId ? nearestUnits.find(u => u.id === previewUnitId) : null;
    const realEta = previewUnitId ? getRealEta(previewUnitId) : null;
    const now = new Date();
    const lines = [
      `═══ BRIEFING INTERVENTION ═══`,
      `Réf: ${selectedCall.id}`,
      `Type: ${selectedCall.type.toUpperCase()}`,
      `Citoyen: ${selectedCall.citizenName}`,
      `Tél: ${selectedCall.phone || "N/A"}`,
      `Coordonnées SOS: ${selectedCall.lat.toFixed(5)}, ${selectedCall.lng.toFixed(5)}`,
      ``,
    ];
    if (previewUnit) {
      lines.push(`── UNITÉ ASSIGNÉE ──`);
      lines.push(`Indicatif: ${previewUnit.callsign}`);
      lines.push(`Type: ${previewUnit.type}`);
      lines.push(`Agent: ${previewUnit.agentName}`);
      lines.push(`Distance: ${previewUnit.distance.toFixed(1)} km`);
      lines.push(`ETA trafic: ${realEta ?? previewUnit.eta} min`);
      lines.push(``);
    }
    lines.push(`Horodatage: ${now.toLocaleDateString("fr-FR")} ${now.toLocaleTimeString("fr-FR")}`);
    lines.push(`═══════════════════════════`);

    navigator.clipboard.writeText(lines.join("\n")).then(() => {
      toast.success("Briefing copié", { description: "Prêt à partager via radio ou messagerie" });
    });
  };

  const handleDeploy = (unit: typeof nearestUnits[0]) => {
    setDeployedUnit(unit.callsign);
    setDeployedUnitId(unit.id);
    setPhase("deployed");
    setNotesList(prev => [...prev, { time: new Date(), text: `Unité ${unit.callsign} déployée vers ${selectedCall.citizenName}` }]);

    const findAndCreateDispatch = async () => {
      const { data: incidents } = await supabase
        .from("incidents").select("id").eq("reference", selectedCall.id).limit(1);
      const incidentId = incidents?.[0]?.id;
      createDispatch.mutate({
        unit_id: unit.id, incident_id: incidentId || undefined,
        status: "dispatched", notes: `Déployé vers ${selectedCall.citizenName}`,
      } as any);
      if (incidentId) updateIncident.mutate({ id: incidentId, status: "dispatched" as any });
    };
    findAndCreateDispatch();
    updateUnit.mutate({ id: unit.id, status: "dispatched" as any });
  };

  const handleAdvancePhase = async (targetPhase?: InterventionPhase) => {
    const defaultNext: Record<string, InterventionPhase> = {
      deployed: "en_route", en_route: "on_scene",
      // on_scene requires explicit choice: "resolved" (treated on scene) or "en_route_hospital"
      en_route_hospital: "arrived_hospital", arrived_hospital: "mission_end", mission_end: "resolved",
    };
    const nextPhase = targetPhase || defaultNext[phase];
    if (!nextPhase) return;

    if (["en_route_hospital", "arrived_hospital", "mission_end"].includes(nextPhase)) {
      setHospitalPathTaken(true);
    }
    setPhase(nextPhase);
    setNotesList(prev => [...prev, { time: new Date(), text: `Statut → ${phaseLabels[nextPhase]}` }]);

    // Update unit status
    // NOTE: Dès en_route_hospital, le patient est pris en charge par l'hôpital,
    // donc l'unité est libérée et peut recevoir une nouvelle mission.
    if (deployedUnitId) {
      // L'unité reste occupée pendant en_route_hospital (transport patient).
      // Elle n'est libérée qu'à arrived_hospital (dépôt effectif) ou fin de mission.
      const releaseUnitPhases: InterventionPhase[] = ["resolved", "mission_end", "arrived_hospital"];
      const unitStatus = releaseUnitPhases.includes(nextPhase) ? "available"
        : nextPhase === "en_route" ? "en_route"
        : nextPhase === "on_scene" ? "on_scene"
        : "dispatched";
      updateUnit.mutate({ id: deployedUnitId, status: unitStatus as any });
    }

    // Update dispatch record
    const currentDispatchStatus = phase === "deployed" ? "dispatched" : phase;
    const { data: dispatchRecords } = await supabase
      .from("dispatches").select("id").eq("unit_id", deployedUnitId || "")
      .order("created_at", { ascending: false }).limit(1);
    if (dispatchRecords?.[0]) {
      const dispatchStatus = nextPhase === "resolved" || nextPhase === "mission_end" ? "completed" : nextPhase;
      const updates: any = { status: dispatchStatus };
      if (nextPhase === "on_scene") updates.arrived_at = new Date().toISOString();
      if (nextPhase === "resolved" || nextPhase === "mission_end") updates.completed_at = new Date().toISOString();
      // Note: hospital_status is set by the hospital app (accepted/refused), NOT auto-set here
      await supabase.from("dispatches").update(updates).eq("id", dispatchRecords[0].id);
    }

    // Update incident
    const { data: incidents } = await supabase
      .from("incidents").select("id").eq("reference", selectedCall.id).limit(1);
    if (incidents?.[0]) {
      const incidentMap: Record<string, string> = {
        en_route: "en_route", on_scene: "arrived",
        en_route_hospital: "en_route_hospital", arrived_hospital: "arrived_hospital",
        mission_end: "ended", resolved: "resolved",
      };
      const incidentUpdates: any = { status: incidentMap[nextPhase] || "in_progress" };
      if (nextPhase === "resolved") incidentUpdates.resolved_at = new Date().toISOString();
      updateIncident.mutate({ id: incidents[0].id, ...incidentUpdates });
    }
  };

  const handleAddNote = async () => {
    if (!operatorNotes.trim()) return;
    setNotesList(prev => [...prev, { time: new Date(), text: operatorNotes.trim() }]);
    const { data: incidents } = await supabase
      .from("incidents").select("id, notes").eq("reference", selectedCall.id).limit(1);
    if (incidents?.[0]) {
      const existing = incidents[0].notes || "";
      const ts = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
      await supabase.from("incidents").update({ notes: existing ? `${existing}\n[${ts}] ${operatorNotes.trim()}` : `[${ts}] ${operatorNotes.trim()}` }).eq("id", incidents[0].id);
    }
    setOperatorNotes("");
  };




  const handleRedirectToStructure = async (structure: any) => {
    setSelectedStructure(structure);
    setAssigningStructure(true);

    try {
      // Find the active dispatch for this incident
      let targetIncidentId = incidentUuid;
      if (!targetIncidentId) {
        const { data: incidents } = await supabase
          .from("incidents").select("id").eq("reference", selectedCall.id).limit(1);
        targetIncidentId = incidents?.[0]?.id || null;
      }

      if (!targetIncidentId) {
        toast.error("Aucun incident trouvé pour cette intervention");
        setAssigningStructure(false);
        return;
      }

      // Fetch the latest dispatch for this incident
      const { data: dispatchRows, error: fetchErr } = await supabase
        .from("dispatches")
        .select("id")
        .eq("incident_id", targetIncidentId)
        .order("created_at", { ascending: false })
        .limit(1);

      if (fetchErr || !dispatchRows?.length) {
        toast.error("Aucun dispatch actif trouvé pour cet incident");
        setAssigningStructure(false);
        return;
      }

      // Update the dispatch with structure info using its ID
      const { error: dispatchError } = await supabase
        .from("dispatches")
        .update({
          assigned_structure_id: structure.id,
          assigned_structure_name: structure.name,
          assigned_structure_lat: structure.lat,
          assigned_structure_lng: structure.lng,
          assigned_structure_phone: structure.phone || null,
          assigned_structure_address: structure.address || null,
          assigned_structure_type: structure.type || null,
          hospital_status: "pending",
          updated_at: new Date().toISOString(),
        })
        .eq("id", dispatchRows[0].id);

      if (dispatchError) throw dispatchError;

      // Also update incident recommended_facility
      await supabase
        .from("incidents")
        .update({
          recommended_facility: structure.name,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetIncidentId);

      setStructureAssigned(true);
      setHospitalStatus("pending");
      setNotesList(prev => [...prev, { time: new Date(), text: `Structure assignée → ${structure.name} (${structure.type}) — en attente d'acceptation` }]);
      toast.success("Structure assignée", { description: `${structure.name} — en attente de réponse de l'hôpital` });
    } catch (err: any) {
      toast.error("Erreur lors de l'assignation", { description: err.message });
    } finally {
      setAssigningStructure(false);
    }
  };




  // Determine if we're on the hospital path
  const hospitalPath = ["en_route_hospital", "arrived_hospital", "mission_end"].includes(phase) || 
    hospitalPathTaken || (phase === "resolved" && selectedStructure);
  const passedOnScene = PHASE_ORDER.indexOf(phase) >= PHASE_ORDER.indexOf("on_scene");

  const timelineEvents: TimelineEvent[] = [
    { time: selectedCall.timestamp, label: "Signal SOS reçu", detail: `${selectedCall.citizenName} · ${selectedCall.type.toUpperCase()}`, status: "done" },
    { time: new Date(selectedCall.timestamp.getTime() + 15000), label: "Triage effectué", status: phase !== "selecting" ? "done" : "active" },
    { time: new Date(), label: "Unité assignée", detail: deployedUnit || "En attente...", status: deployedUnit ? "done" : phase === "selecting" ? "active" : "pending" },
    { time: new Date(), label: "En route", detail: deployedUnit ? `${deployedUnit} en déplacement` : undefined, status: phase === "en_route" ? "active" : passedOnScene ? "done" : "pending" },
    { time: new Date(), label: "Sur zone", status: phase === "on_scene" ? "active" : (passedOnScene && phase !== "en_route") ? "done" : "pending" },
  ];

  // Insert field events from dispatch_timeline (rescuer actions on the ground)
  if (fieldEvents.length > 0 && passedOnScene) {
    const fieldEventTypeIcons: Record<string, string> = {
      assessment: "🩺", care_action: "💊", vitals_update: "📊",
      evacuation_decision: "🚑", note: "📝", photo: "📷",
      patient_handover: "🏥", hospital_departure: "🚑", hospital_arrival: "🏥",
      mission_end: "✅", status_change: "🔄",
    };
    for (const fe of fieldEvents) {
      // Skip status_change events as they're already shown in the main timeline
      if (fe.event_type === "status_change") continue;
      const icon = fieldEventTypeIcons[fe.event_type] || "📋";
      timelineEvents.push({
        time: new Date(fe.created_at),
        label: `${icon} ${fe.title}`,
        detail: fe.description || undefined,
        status: "done",
        isFieldEvent: true,
        eventType: fe.event_type,
      });
    }
  }

  if (hospitalPath) {
    // Hospital transfer path — show hospital acceptance flow
    const structName = selectedStructure?.name || "Hôpital";

    // Step: Structure assigned / waiting for hospital acceptance
    if (structureAssigned || selectedStructure) {
      const hospitalAccepted = hospitalStatus === "accepted";
      const hospitalRefused = hospitalStatus === "refused";
      const hospitalPending = !hospitalAccepted && !hospitalRefused;

      timelineEvents.push({
        time: new Date(),
        label: `Structure assignée → ${structName}`,
        detail: hospitalPending ? "⏳ En attente d'acceptation..." :
                hospitalAccepted ? "✓ Accepté par l'hôpital" :
                "✗ Refusé par l'hôpital",
        status: "done",
      });

      timelineEvents.push({
        time: new Date(),
        label: hospitalAccepted ? `✓ ${structName} a accepté` :
               hospitalRefused ? `✗ ${structName} a refusé` :
               `⏳ Attente réponse de ${structName}`,
        status: hospitalAccepted ? "done" : hospitalRefused ? "done" : "active",
      });
    }

    timelineEvents.push(
      { time: new Date(), label: `En route → ${structName}`, status: phase === "en_route_hospital" ? "active" : PHASE_ORDER.indexOf(phase) > PHASE_ORDER.indexOf("en_route_hospital") ? "done" : "pending" },
      { time: new Date(), label: `Arrivé à ${structName}`, status: phase === "arrived_hospital" ? "active" : PHASE_ORDER.indexOf(phase) > PHASE_ORDER.indexOf("arrived_hospital") ? "done" : "pending" },
      { time: new Date(), label: "Fin de mission", status: phase === "mission_end" || phase === "resolved" ? "done" : "pending" },
    );
  } else if (phase === "resolved" && !hospitalPath) {
    // Treated on scene — direct resolve
    timelineEvents.push(
      { time: new Date(), label: "Traité sur place", detail: "Intervention résolue sans évacuation", status: "done" },
    );
  } else if (passedOnScene && !hospitalPath) {
    // On scene but not yet resolved — show the decision point
    if (structureAssigned || selectedStructure) {
      const structName = selectedStructure?.name || "Hôpital";
      const hospitalAccepted = hospitalStatus === "accepted";
      const hospitalRefused = hospitalStatus === "refused";
      const hospitalPending = !hospitalAccepted && !hospitalRefused;

      timelineEvents.push({
        time: new Date(),
        label: `Structure assignée → ${structName}`,
        status: "done",
      });

      timelineEvents.push({
        time: new Date(),
        label: hospitalAccepted ? `✓ ${structName} a accepté` :
               hospitalRefused ? `✗ ${structName} a refusé` :
               `⏳ Attente réponse de ${structName}`,
        detail: hospitalPending ? "L'urgentiste attend la confirmation" : undefined,
        status: hospitalAccepted ? "done" : hospitalRefused ? "done" : "active",
      });
    }

    // Show pending decision: treat on site or evacuate
    timelineEvents.push({
      time: new Date(),
      label: "Décision en cours",
      detail: "Traitement sur place ou évacuation",
      status: "active",
    });
  }

  timelineEvents.push(
    { time: new Date(), label: "Résolu", status: phase === "resolved" ? "done" : "pending" },
  );

  const previewUnit = previewUnitId ? nearestUnits.find(u => u.id === previewUnitId) : null;

  return (
    <>
    <div className="h-full flex">
      {/* Timeline */}
      <div className="w-56 border-r border-border flex flex-col overflow-y-auto flex-shrink-0">
        {onBack && (
          <button onClick={onBack} className="flex items-center gap-1.5 px-3 py-2 border-b border-border text-[10px] font-medium text-primary hover:bg-accent/30 transition-colors">
            <ArrowRight className="w-3 h-3 rotate-180" /> Centre d'Appels
          </button>
        )}
        <div className="p-3 border-b border-border">
          <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-critical font-semibold mb-1.5">
            <AlertCircle className="w-3 h-3" /> Intervention Active
          </div>
          <div className="text-sm font-semibold text-foreground">{selectedCall.citizenName}</div>
          <div className="text-[10px] text-muted-foreground font-mono">{selectedCall.id}</div>
          <div className="flex items-center gap-1.5 mt-1">
            <CopyableCoordinates lat={selectedCall.lat} lng={selectedCall.lng} precision={5} className="text-[9px]" />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span className={cn("text-[9px] px-1.5 py-0.5 font-semibold border",
              phase === "resolved" ? "bg-success/10 text-success border-success/30" : "bg-warning/10 text-warning border-warning/30"
            )}>{phaseLabels[phase]}</span>
            <button onClick={handleCopyBriefing} className="flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 text-primary hover:bg-primary/10 border border-primary/30 transition-colors" title="Copier le briefing complet">
              <Copy className="w-2.5 h-2.5" /> Briefing
            </button>
          </div>
          {incidentUuid && (
            <button onClick={() => setShowCitizenDossier(true)}
              className="mt-1.5 w-full flex items-center justify-center gap-1 text-[9px] px-2 py-1 font-semibold bg-primary/10 text-primary hover:bg-primary/20 border border-primary/30 transition-colors">
              <FileText className="w-3 h-3" /> Dossier Citoyen Complet
            </button>
          )}
        </div>

        <div className="p-3 flex-1">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">Chronologie</div>
          <div className="space-y-0">
            {timelineEvents.map((event, i) => (
              <div key={i} className="flex gap-2.5 relative">
                {i < timelineEvents.length - 1 && (
                  <div className={cn("absolute left-[6px] top-3.5 w-px h-full", event.status === "done" ? "bg-success/40" : "bg-border")} />
                )}
                <div className="flex-shrink-0 mt-0.5 relative z-10">
                  {event.status === "done" ? (
                    <CheckCircle className="w-3.5 h-3.5 text-success" />
                  ) : event.status === "active" ? (
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-primary bg-primary/20 flex items-center justify-center">
                      <div className="w-1 h-1 rounded-full bg-primary animate-pulse" />
                    </div>
                  ) : (
                    <div className="w-3.5 h-3.5 rounded-full border border-border bg-muted" />
                  )}
                </div>
                <div className="pb-3 min-w-0">
                  <div className={cn("text-[10px] font-medium",
                    event.isFieldEvent ? "text-accent-foreground" :
                    event.status === "done" ? "text-foreground" : event.status === "active" ? "text-primary" : "text-muted-foreground"
                  )}>{event.label}</div>
                  {event.detail && <div className="text-[9px] text-muted-foreground mt-0.5">{event.detail}</div>}
                  {event.isFieldEvent && <div className="text-[8px] text-muted-foreground font-mono">{event.time.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live traffic badge */}
        {routesFetchedAt && (
          <div className="p-2 border-t border-border">
            <div className="flex items-center gap-1 text-[8px] text-muted-foreground">
              <Activity className="w-2.5 h-2.5 text-success" />
              <span>Trafic en direct</span>
              <span className="font-mono">{routesFetchedAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
          </div>
        )}

        {selectedStructure && (
          <div className="p-2.5 border-t border-border bg-primary/5">
            <div className="text-[9px] uppercase tracking-wider text-primary font-semibold mb-0.5">Redirection</div>
            <div className="text-[10px] text-foreground font-medium">{selectedStructure.name}</div>
            <div className="text-[9px] text-muted-foreground">{selectedStructure.address}</div>
          </div>
        )}

        {/* Hospital admission data - realtime */}
        {hospitalData && Object.keys(hospitalData).length > 0 && (
          <HospitalDataPanel data={hospitalData} dispatchId={activeDispatchId || undefined} structureName={selectedStructure?.name} incidentRef={selectedCall?.id} citizenName={selectedCall?.citizenName} />
        )}
      </div>

      {/* Map */}
      <div className="flex-1 flex flex-col relative">
        <div className="absolute inset-0">
          <DispatchMapbox
            sosLat={selectedCall.lat}
            sosLng={selectedCall.lng}
            unitLat={previewUnit?.lat}
            unitLng={previewUnit?.lng}
            unitCallsign={previewUnit?.callsign}
            selectedUnitId={previewUnitId || undefined}
            allUnits={allMapUnits}
            className="h-full"
            onRoutesReady={handleRoutesReady}
            onUnitClick={handleUnitClickFromMap}
          />
        </div>

        {/* Briefing panel when unit previewed */}
        {previewUnit && getRealEta(previewUnit.id) && (
          <div className="absolute top-3 left-3 bg-card/90 backdrop-blur-sm border border-border px-3 py-2 z-20 max-w-[260px]">
            <div className="flex items-center justify-between mb-1">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Résumé Dispatch</div>
              <button onClick={handleCopyBriefing} className="p-0.5 hover:bg-accent rounded transition-colors" title="Copier">
                <Copy className="w-3 h-3 text-muted-foreground" />
              </button>
            </div>
            <div className="space-y-0.5 text-[9px]">
              <div className="text-foreground"><span className="text-muted-foreground">Réf:</span> {selectedCall.id}</div>
              <div className="text-foreground"><span className="text-muted-foreground">Type:</span> {selectedCall.type.toUpperCase()}</div>
              <div className="text-foreground"><span className="text-muted-foreground">Unité:</span> {previewUnit.callsign} ({previewUnit.type})</div>
              <div className="text-foreground">
                <span className="text-muted-foreground">ETA:</span>{" "}
                <span className="text-primary font-bold">{getRealEta(previewUnit.id)} min</span>
                <span className="text-muted-foreground ml-1">({previewUnit.distance.toFixed(1)} km)</span>
              </div>
            </div>
          </div>
        )}

        {deployedUnit && !previewUnit && (
          <div className="absolute top-3 left-3 bg-card/90 backdrop-blur-sm border border-border px-3 py-2 z-20">
            <div className="flex items-center gap-1.5">
              <Radio className={cn("w-3 h-3", phase === "resolved" ? "text-success" : "text-primary animate-pulse")} />
              <div>
                <div className="text-[9px] text-muted-foreground uppercase tracking-wider font-semibold">
                  {phase === "resolved" ? "Terminée" : "Suivi en Cours"}
                </div>
                <div className="text-[10px] text-foreground font-medium">
                  {deployedUnit} <ArrowRight className="w-2.5 h-2.5 inline" /> {selectedCall.citizenName}
                </div>
              </div>
            </div>
          </div>
        )}

        {deployedUnit && phase !== "resolved" && (
          <div className="absolute bottom-3 left-3 right-3 z-20 space-y-1.5">
            {/* Hospital status indicator */}
            {structureAssigned && phase === "on_scene" && (
              <div className={cn("w-full flex items-center justify-center gap-1.5 px-4 py-2 text-[10px] font-semibold border",
                hospitalStatus === "accepted" ? "bg-success/10 text-success border-success/30" :
                hospitalStatus === "refused" ? "bg-critical/10 text-critical border-critical/30" :
                "bg-warning/10 text-warning border-warning/30 animate-pulse"
              )}>
                <Building2 className="w-3 h-3" />
                {hospitalStatus === "accepted" ? `✓ ${selectedStructure?.name || "Hôpital"} a accepté` :
                 hospitalStatus === "refused" ? `✗ ${selectedStructure?.name || "Hôpital"} a refusé — réassigner` :
                 `⏳ En attente de réponse de ${selectedStructure?.name || "l'hôpital"}...`}
              </div>
            )}
            {phase === "on_scene" ? (
              <>
                <button onClick={() => handleAdvancePhase("resolved")}
                  className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-success text-foreground text-[10px] font-semibold hover:bg-success/90 transition-colors">
                  <CheckCircle className="w-3 h-3" /> Traité sur place → Résolu
                </button>
                {hospitalStatus === "accepted" && (
                  <button onClick={() => handleAdvancePhase("en_route_hospital")}
                    className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-warning text-foreground text-[10px] font-semibold hover:bg-warning/90 transition-colors">
                    <Building2 className="w-3 h-3" /> En route vers l'hôpital
                  </button>
                )}
              </>
            ) : (
              <button onClick={() => handleAdvancePhase()}
                className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                <ArrowRight className="w-3 h-3" />
                Passer à : {phaseLabels[
                  phase === "deployed" ? "en_route" :
                  phase === "en_route" ? "on_scene" :
                  phase === "en_route_hospital" ? "arrived_hospital" :
                  phase === "arrived_hospital" ? "mission_end" :
                  phase === "mission_end" ? "resolved" : "resolved"
                ]}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right panel */}
      <div className="w-72 border-l border-border flex flex-col flex-shrink-0">
        <div className="p-2.5 border-b border-border">
          <label className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 block">Type d'urgence</label>
          <div className="relative">
            <button onClick={() => setShowUrgencyDropdown(!showUrgencyDropdown)}
              className="w-full flex items-center justify-between px-2.5 py-1 bg-muted text-[10px] text-foreground border border-border hover:border-primary/30 transition-colors">
              <span className={urgencyType ? "text-foreground" : "text-muted-foreground"}>
                {urgencyType ? urgencyCategoryLabels[urgencyType] : "Sélectionner..."}
              </span>
              <ChevronDown className="w-2.5 h-2.5 text-muted-foreground" />
            </button>
            {showUrgencyDropdown && (
              <div className="absolute z-20 top-full left-0 right-0 mt-0.5 bg-card border border-border shadow-lg overflow-hidden max-h-40 overflow-y-auto">
                <button onClick={() => { setUrgencyType(""); setShowUrgencyDropdown(false); }}
                  className="w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent transition-colors text-muted-foreground">Tous</button>
                {(Object.keys(urgencyCategoryLabels) as UrgencyCategory[]).map(cat => (
                  <button key={cat} onClick={() => { setUrgencyType(cat); setShowUrgencyDropdown(false); }}
                    className={cn("w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent transition-colors",
                      urgencyType === cat ? "bg-accent text-primary" : "text-foreground"
                    )}>{urgencyCategoryLabels[cat]}</button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex border-b border-border">
          <button onClick={() => setActiveTab("units")}
            className={cn("flex-1 py-1.5 text-[9px] uppercase tracking-wider font-semibold transition-colors",
              activeTab === "units" ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
            )}>Unités ({nearestUnits.length})</button>
          <button onClick={() => setActiveTab("structures")}
            className={cn("flex-1 py-1.5 text-[9px] uppercase tracking-wider font-semibold transition-colors",
              activeTab === "structures" ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
            )}>Structures ({legacyStructures.length})</button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {activeTab === "units" ? (
            !deployedUnit ? (
              nearestUnits.length === 0 ? (
                <div className="text-center py-8 px-3"><p className="text-[10px] text-muted-foreground">Aucune unité disponible</p></div>
              ) : (
                <div className="p-2.5 space-y-1.5">
                  {nearestUnits.map((unit, i) => {
                    const realEta = getRealEta(unit.id);
                    const congestion = unitRouteData[unit.id]?.[0]?.congestion;
                    const isClosest = i === 0;
                    const isFastest = unit.id === fastestUnitId;
                    const comment = getDecisionComment(unit, realEta, congestion, isClosest, isFastest);

                    return (
                      <div key={unit.id}
                        onClick={() => setPreviewUnitId(prev => prev === unit.id ? null : unit.id)}
                        className={cn(
                          "border p-2.5 transition-all cursor-pointer",
                          previewUnitId === unit.id
                            ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                            : "border-border hover:border-primary/30"
                        )}>
                        <div className="flex items-start justify-between mb-1.5">
                          <div className="flex items-center gap-1.5">
                            <div className={cn("text-[9px] font-bold px-1 py-0.5", unitBgMap[unit.type] || "", unitColorMap[unit.type] || "")}>#{i + 1}</div>
                            <div>
                              <div className="text-[11px] font-semibold text-foreground">{unit.callsign}</div>
                              <div className="text-[9px] text-muted-foreground">{unit.agentName}</div>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-0.5">
                            <span className={cn("text-[9px] font-medium capitalize", unitColorMap[unit.type] || "")}>{unit.type}</span>
                            <span className={cn("text-[7px] px-1 py-px font-semibold uppercase tracking-wider",
                              unit.status === "available" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"
                            )}>{unit.status === "available" ? "Disponible" : unit.status === "en_intervention" ? "En intervention" : unit.status === "en_patrouille" ? "Patrouille" : unit.status}</span>
                            {isFastest && realEta && (
                              <span className="text-[7px] px-1 py-px bg-success/10 text-success font-semibold uppercase tracking-wider">Rapide</span>
                            )}
                          </div>
                        </div>

                        {unit.vehicleType && <div className="text-[9px] text-muted-foreground mb-1">{unit.vehicleType}</div>}

                        <div className="flex items-center gap-2 text-[9px] text-muted-foreground mb-1">
                          {unit.hasGPS ? (
                            <>
                              <span className="flex items-center gap-0.5"><MapPin className="w-2.5 h-2.5" />{unit.distance.toFixed(1)} km</span>
                              {realEta ? (
                                <span className="flex items-center gap-0.5 text-foreground font-semibold">
                                  <Clock className="w-2.5 h-2.5 text-primary" />
                                  {realEta} min
                                  <span className="text-[7px] px-1 py-px bg-primary/10 text-primary font-medium ml-0.5">TRAFIC</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />~{unit.eta} min</span>
                              )}
                            </>
                          ) : (
                            <span className="flex items-center gap-0.5 text-warning">
                              <MapPin className="w-2.5 h-2.5" /> Pas de GPS — distance inconnue
                            </span>
                          )}
                        </div>

                        {/* Congestion mini-bar */}
                        {congestion && congestion.length > 0 && (
                          <div className="flex gap-px h-1 mb-1.5 rounded-full overflow-hidden">
                            {congestion.map((c, ci) => (
                              <div key={ci} className="flex-1" style={{
                                background: c === "low" ? "hsl(142, 71%, 45%)" :
                                  c === "moderate" ? "hsl(38, 92%, 50%)" :
                                  c === "heavy" ? "hsl(0, 84%, 60%)" :
                                  c === "severe" ? "hsl(0, 84%, 40%)" : "hsl(214, 84%, 56%)"
                              }} />
                            ))}
                          </div>
                        )}

                        {/* Decision comment */}
                        {comment && (
                          <div className={cn("flex items-center gap-1 text-[8px] mb-2", comment.color)}>
                            {comment.icon}
                            <span>{comment.text}</span>
                          </div>
                        )}

                        <button onClick={(e) => { e.stopPropagation(); handleDeploy(unit); }}
                          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-all">
                          <Send className="w-2.5 h-2.5" /> Déployer {unit.callsign}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <FollowUpPanel
                operatorNotes={operatorNotes} setOperatorNotes={setOperatorNotes}
                notesList={notesList} handleAddNote={handleAddNote}
                closingReport={closingReport} setClosingReport={setClosingReport}
                phase={phase}
              />
            )
          ) : (
            <div className="p-2.5 space-y-1.5">
              {legacyStructures.length === 0 ? (
                <div className="text-center py-8"><p className="text-[10px] text-muted-foreground">Aucune structure pour ce type</p></div>
              ) : (
                legacyStructures.map((s, i) => (
                  <div key={s.id} className={cn("border p-2.5 transition-all cursor-pointer",
                    selectedStructure?.id === s.id ? "border-primary/50 bg-primary/5" : "border-border hover:border-primary/30"
                  )}>
                    <div className="flex items-start justify-between mb-1">
                      <div>
                        <div className="text-[10px] font-medium text-foreground flex items-center gap-1">
                          <span className="text-[9px] px-1 py-0.5 bg-accent text-muted-foreground font-bold">#{i + 1}</span>
                          {s.name}
                        </div>
                        <div className="text-[9px] text-muted-foreground mt-0.5">{structureTypeLabels[s.type]}</div>
                      </div>
                      <div className={cn("w-1.5 h-1.5 rounded-full mt-1", s.isOpen ? "bg-success" : "bg-critical")} />
                    </div>
                    <div className="flex items-center gap-2 text-[9px] text-muted-foreground mb-1">
                      <span className="flex items-center gap-0.5"><MapPin className="w-2.5 h-2.5" />{s.distance.toFixed(1)} km</span>
                      <span className="flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />~{s.eta} min</span>
                      {s.availableBeds !== undefined && <span>{s.availableBeds} lits</span>}
                    </div>
                    <button onClick={() => handleRedirectToStructure(s)}
                      disabled={assigningStructure || (structureAssigned && selectedStructure?.id === s.id)}
                      className={cn("w-full flex items-center justify-center gap-1.5 px-2.5 py-1 text-[10px] font-semibold transition-colors",
                        structureAssigned && selectedStructure?.id === s.id
                          ? "bg-success/10 text-success border border-success/30"
                          : selectedStructure?.id === s.id && assigningStructure
                          ? "bg-accent text-muted-foreground animate-pulse"
                          : "bg-accent text-foreground hover:bg-accent/80"
                      )}>
                      {structureAssigned && selectedStructure?.id === s.id ? (
                        <><CheckCircle className="w-2.5 h-2.5" /> Structure assignée ✓</>
                      ) : assigningStructure && selectedStructure?.id === s.id ? (
                        <><Activity className="w-2.5 h-2.5 animate-spin" /> Envoi en cours...</>
                      ) : (
                        <><Send className="w-2.5 h-2.5" /> Assigner &amp; Envoyer</>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>

      {/* Citizen Dossier Overlay */}
      {showCitizenDossier && incidentUuid && (
        <CitizenDossier
          incidentId={incidentUuid}
          incidentRef={selectedCall.id}
          citizenName={selectedCall.citizenName}
          citizenPhone={selectedCall.phone}
          onClose={() => setShowCitizenDossier(false)}
        />
      )}

      {/* Hospital refusal alert — persistent until operator acknowledges */}
      <HospitalRefusalDialog
        open={showRefusalDialog}
        structureName={selectedStructure?.name || "Hôpital"}
        reason={hospitalNotes}
        respondedAt={hospitalRespondedAt}
        onClose={() => {
          setShowRefusalDialog(false);
          setAcknowledgedRefusalAt(hospitalRespondedAt);
        }}
        onReassign={() => {
          // Reset structure selection so the operator can pick a new one
          setSelectedStructure(null);
          setStructureAssigned(false);
          setHospitalStatus(null);
          setActiveTab("structures");
        }}
      />
    </>
  );
}

function FollowUpPanel({
  operatorNotes, setOperatorNotes, notesList, handleAddNote, closingReport, setClosingReport, phase,
}: {
  operatorNotes: string; setOperatorNotes: (v: string) => void;
  notesList: { time: Date; text: string }[]; handleAddNote: () => void;
  closingReport: string; setClosingReport: (v: string) => void;
  phase: InterventionPhase;
}) {
  return (
    <div className="flex flex-col h-full">
      <div className="p-2.5 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
          <MessageSquare className="w-2.5 h-2.5" /> Notes
        </div>
        <div className="flex gap-1.5">
          <input type="text" value={operatorNotes} onChange={e => setOperatorNotes(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleAddNote()} placeholder="Note..."
            className="flex-1 px-2 py-1 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
          <button onClick={handleAddNote} className="px-2 py-1 bg-accent text-foreground text-[10px] hover:bg-accent/80 transition-colors">
            <Send className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {notesList.map((note, i) => (
          <div key={i} className="flex gap-1.5 text-[9px]">
            <span className="text-muted-foreground font-mono whitespace-nowrap">
              {note.time.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
            <span className="text-foreground">{note.text}</span>
          </div>
        ))}
        {notesList.length === 0 && <div className="text-[9px] text-muted-foreground text-center py-4">Aucune note</div>}
      </div>
      {(phase === "resolved" || phase === "mission_end") && (
        <div className="p-2.5 border-t border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
            <FileText className="w-2.5 h-2.5" /> Rapport de Clôture
          </div>
          <textarea value={closingReport} onChange={e => setClosingReport(e.target.value)}
            placeholder="Résumé de l'intervention..." rows={3}
            className="w-full px-2.5 py-1.5 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          <button onClick={() => toast.success("Intervention clôturée et archivée")}
            className="w-full mt-1.5 flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-success text-foreground hover:bg-success/90 transition-colors">
            <CheckCircle className="w-3 h-3" /> Clôturer & Archiver
          </button>
        </div>
      )}
    </div>
  );
}

const ARRIVAL_MODE_LABELS: Record<string, string> = {
  AMBULANCE: "Ambulance", SMUR: "Unité SMUR", MOTO: "Moto intervention", PERSONNEL: "Transport perso",
  ambulance: "Ambulance", transport_prive: "Transport perso",
};
const ARRIVAL_STATE_LABELS: Record<string, string> = {
  stable: "Stable", critique: "Critique", inconscient: "Inconscient",
};
const SERVICE_LABELS: Record<string, string> = {
  urgence_generale: "Urgence Générale", trauma: "Traumatologie", pediatrie: "Pédiatrie",
  cardiologie: "Cardiologie", chirurgie: "Chirurgie", maternite: "Maternité", reanimation: "Réanimation",
};
const HOSPITAL_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  en_attente: { label: "En attente", color: "text-warning" },
  en_cours: { label: "En cours", color: "text-primary" },
  admis: { label: "Patient admis", color: "text-success" },
  triage: { label: "Triage en cours", color: "text-primary" },
  prise_en_charge: { label: "Prise en charge", color: "text-primary" },
  monitoring: { label: "Monitoring", color: "text-primary" },
  termine: { label: "Terminé", color: "text-success" },
};

const OBS_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  Amélioration: { label: "↑ Amélioration", color: "text-success" },
  Stable: { label: "→ Stable", color: "text-primary" },
  Aggravation: { label: "↓ Aggravation", color: "text-critical" },
};

function HospitalDataPanel({ data, dispatchId, structureName, incidentRef, citizenName }: { data: Record<string, any>; dispatchId?: string; structureName?: string; incidentRef?: string; citizenName?: string }) {
  const [showFullDossier, setShowFullDossier] = useState(false);
  const status = data.status;
  const statusInfo = HOSPITAL_STATUS_LABELS[status] || { label: status, color: "text-muted-foreground" };

  const observations: any[] = Array.isArray(data.observations) ? data.observations : [];
  const treatments: any[] = Array.isArray(data.treatments) ? data.treatments : [];
  const exams: any[] = Array.isArray(data.exams) ? data.exams : [];
  const timeline: any[] = Array.isArray(data.timeline) ? data.timeline : [];

  return (
    <div className="border-t border-border bg-accent/30 overflow-y-auto max-h-80">
      <div className="p-2.5">
        <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-primary font-semibold mb-2">
          <Building2 className="w-3 h-3" /> Données hôpital
          <span className="ml-auto text-[7px] px-1 py-px bg-success/10 text-success font-medium">LIVE</span>
        </div>

        {/* Full Dossier Button */}
        {dispatchId && (
          <button onClick={() => setShowFullDossier(true)}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 mb-2 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
            <FileText className="w-3 h-3" /> Voir le dossier complet
          </button>
        )}

        {showFullDossier && dispatchId && (
          <HospitalFullDossier
            dispatchId={dispatchId}
            hospitalData={data}
            structureName={structureName}
            incidentRef={incidentRef}
            citizenName={citizenName}
            onClose={() => setShowFullDossier(false)}
          />
        )}

        {/* Status */}
        {status && (
          <div className="flex items-center gap-1.5 mb-2 px-2 py-1 bg-card border border-border">
            <Stethoscope className="w-3 h-3 text-primary" />
            <span className={cn("text-[10px] font-semibold", statusInfo.color)}>{statusInfo.label}</span>
          </div>
        )}

        <div className="space-y-1.5">
          {/* Arrival mode */}
          {data.arrivalMode && (
            <div className="flex items-center gap-1.5 text-[9px]">
              <Ambulance className="w-3 h-3 text-muted-foreground" />
              <span className="text-muted-foreground">Arrivée:</span>
              <span className="text-foreground font-medium">{ARRIVAL_MODE_LABELS[data.arrivalMode] || data.arrivalMode}</span>
            </div>
          )}

          {/* Arrival state */}
          {data.arrivalState && (
            <div className="flex items-center gap-1.5 text-[9px]">
              <Heart className="w-3 h-3 text-muted-foreground" />
              <span className="text-muted-foreground">État:</span>
              <span className={cn("font-medium",
                data.arrivalState === "critique" ? "text-critical" :
                data.arrivalState === "inconscient" ? "text-warning" : "text-success"
              )}>{ARRIVAL_STATE_LABELS[data.arrivalState] || data.arrivalState}</span>
            </div>
          )}

          {/* Admission service */}
          {data.admissionService && (
            <div className="flex items-center gap-1.5 text-[9px]">
              <ClipboardList className="w-3 h-3 text-muted-foreground" />
              <span className="text-muted-foreground">Service:</span>
              <span className="text-foreground font-medium">{SERVICE_LABELS[data.admissionService] || data.admissionService}</span>
            </div>
          )}

          {/* Arrival time */}
          {data.arrivalTime && (
            <div className="flex items-center gap-1.5 text-[9px]">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <span className="text-muted-foreground">Heure arrivée:</span>
              <span className="text-foreground font-medium">{data.arrivalTime}</span>
            </div>
          )}

          {/* Triage level */}
          {data.triageLevel && (
            <div className="flex items-center gap-1.5 text-[9px]">
              <AlertCircle className="w-3 h-3 text-muted-foreground" />
              <span className="text-muted-foreground">Triage:</span>
              <span className={cn("font-semibold px-1.5 py-0.5",
                data.triageLevel === "rouge" ? "bg-critical/10 text-critical" :
                data.triageLevel === "orange" ? "bg-warning/10 text-warning" :
                data.triageLevel === "jaune" ? "bg-yellow-500/10 text-yellow-600" :
                "bg-success/10 text-success"
              )}>{data.triageLevel?.toUpperCase()}</span>
            </div>
          )}

          {/* Triage details: symptoms, provisional diagnostic, notes */}
          {(data.symptoms || data.provisionalDiagnosis || data.triageNotes || data.triageRecordedAt) && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <ClipboardList className="w-2.5 h-2.5" /> Détails triage
              </div>
              <div className="space-y-1 text-[8px]">
                {data.symptoms && (
                  <div><span className="text-muted-foreground">Symptômes:</span> <span className="text-foreground">{Array.isArray(data.symptoms) ? data.symptoms.join(", ") : data.symptoms}</span></div>
                )}
                {data.provisionalDiagnosis && (
                  <div><span className="text-muted-foreground">Diagnostic provisoire:</span> <span className="text-foreground font-medium">{data.provisionalDiagnosis}</span></div>
                )}
                {data.triageNotes && (
                  <div><span className="text-muted-foreground">Notes triage:</span> <span className="text-foreground italic">{data.triageNotes}</span></div>
                )}
                {data.triageRecordedAt && (
                  <div><span className="text-muted-foreground">Enregistré à:</span> <span className="text-foreground">{data.triageRecordedAt}</span></div>
                )}
              </div>
            </div>
          )}

          {/* Vitals */}
          {data.vitals && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <Thermometer className="w-2.5 h-2.5" /> Signes vitaux
              </div>
              <div className="grid grid-cols-2 gap-1 text-[8px]">
                {data.vitals.bloodPressure && (
                  <div><span className="text-muted-foreground">TA:</span> <span className="text-foreground font-medium">{data.vitals.bloodPressure}</span></div>
                )}
                {data.vitals.heartRate && (
                  <div><span className="text-muted-foreground">FC:</span> <span className="text-foreground font-medium">{data.vitals.heartRate} bpm</span></div>
                )}
                {data.vitals.temperature && (
                  <div><span className="text-muted-foreground">T°:</span> <span className="text-foreground font-medium">{data.vitals.temperature}°C</span></div>
                )}
                {data.vitals.spO2 && (
                  <div><span className="text-muted-foreground">SpO₂:</span> <span className="text-foreground font-medium">{data.vitals.spO2}%</span></div>
                )}
                {data.vitals.respiratoryRate && (
                  <div><span className="text-muted-foreground">FR:</span> <span className="text-foreground font-medium">{data.vitals.respiratoryRate}/min</span></div>
                )}
                {data.vitals.glasgowScore && (
                  <div><span className="text-muted-foreground">Glasgow:</span> <span className="text-foreground font-medium">{data.vitals.glasgowScore}/15</span></div>
                )}
                {data.vitals.painScore && (
                  <div><span className="text-muted-foreground">Douleur:</span> <span className="text-foreground font-medium">{data.vitals.painScore}/10</span></div>
                )}
                {data.vitals.weight && (
                  <div><span className="text-muted-foreground">Poids:</span> <span className="text-foreground font-medium">{data.vitals.weight} kg</span></div>
                )}
              </div>
            </div>
          )}

          {/* ─── PEC: Treatment summary ─── */}
          {data.treatment && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <Activity className="w-2.5 h-2.5" /> Traitements administrés
              </div>
              <p className="text-[9px] text-foreground">{data.treatment}</p>
            </div>
          )}

          {/* ─── PEC: Observations ─── */}
          {observations.length > 0 && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <FileText className="w-2.5 h-2.5" /> Observations ({observations.length})
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {observations.slice(-5).map((obs: any, i: number) => {
                  const obsStatus = OBS_STATUS_LABELS[obs.status];
                  return (
                    <div key={obs.id || i} className="text-[8px] flex items-start gap-1">
                      <span className="text-muted-foreground shrink-0">{obs.time || "—"}</span>
                      {obsStatus && <span className={cn("shrink-0 font-semibold", obsStatus.color)}>{obsStatus.label}</span>}
                      <span className="text-foreground truncate">{obs.text}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ─── PEC: Exams ─── */}
          {exams.length > 0 && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <Stethoscope className="w-2.5 h-2.5" /> Examens ({exams.length})
              </div>
              <div className="space-y-0.5 max-h-20 overflow-y-auto">
                {exams.map((exam: any, i: number) => (
                  <div key={exam.id || i} className="text-[8px] flex items-center gap-1">
                    <span className={cn("w-1.5 h-1.5 rounded-full shrink-0",
                      exam.status === "done" ? "bg-success" : exam.status === "pending" ? "bg-warning" : "bg-muted-foreground"
                    )} />
                    <span className="text-foreground">{exam.label}</span>
                    {exam.result && <span className="text-muted-foreground ml-auto">→ {exam.result}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ─── PEC: Timeline ─── */}
          {timeline.length > 0 && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <Clock className="w-2.5 h-2.5" /> Fil chronologique ({timeline.length})
              </div>
              <div className="space-y-0.5 max-h-24 overflow-y-auto">
                {timeline.slice(-8).map((entry: any, i: number) => (
                  <div key={entry.id || i} className="text-[8px] flex items-start gap-1">
                    <span className="text-muted-foreground shrink-0">{entry.time || "—"}</span>
                    <span className={cn("shrink-0 w-1.5 h-1.5 rounded-full mt-0.5",
                      entry.type === "alert" ? "bg-critical" :
                      entry.type === "medication" ? "bg-primary" :
                      entry.type === "test" ? "bg-warning" : "bg-muted-foreground"
                    )} />
                    <span className="text-foreground">{entry.action}</span>
                    {entry.user && <span className="text-muted-foreground ml-auto text-[7px]">{entry.user}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ─── Monitoring ─── */}
          {data.monitoringStatus && (
            <div className="mt-1.5 p-1.5 bg-card border border-border">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <Activity className="w-2.5 h-2.5" /> Monitoring
              </div>
              <div className="flex items-center gap-1.5 text-[9px]">
                <span className="text-muted-foreground">État:</span>
                <span className={cn("font-semibold",
                  data.monitoringStatus === "amelioration" ? "text-success" :
                  data.monitoringStatus === "degradation" ? "text-critical" : "text-primary"
                )}>
                  {data.monitoringStatus === "amelioration" ? "↑ Amélioration" :
                   data.monitoringStatus === "degradation" ? "↓ Dégradation" : "→ Stable"}
                </span>
              </div>
              {data.transferTarget && (
                <div className="flex items-center gap-1.5 text-[9px] mt-1">
                  <span className="text-muted-foreground">Transfert vers:</span>
                  <span className="text-foreground font-medium">{data.transferTarget}</span>
                </div>
              )}
              {data.monitoringNotes && (
                <p className="text-[8px] text-foreground mt-1 italic">{data.monitoringNotes}</p>
              )}
            </div>
          )}

          {/* ─── Discharge / Clôture ─── */}
          {data.dischargeType && (
            <div className="mt-1.5 p-1.5 bg-card border border-border border-l-2 border-l-success">
              <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                <CheckCircle className="w-2.5 h-2.5 text-success" /> Sortie patient
              </div>
              <div className="space-y-0.5 text-[8px]">
                <div>
                  <span className="text-muted-foreground">Type:</span>{" "}
                  <span className="text-foreground font-medium">
                    {data.dischargeType === "guerison" ? "Guérison" :
                     data.dischargeType === "transfert" ? "Transfert" :
                     data.dischargeType === "deces" ? "Décès" :
                     data.dischargeType === "sortie_contre_avis" ? "Sortie contre avis" : data.dischargeType}
                  </span>
                </div>
                {data.dischargeNotes && (
                  <div><span className="text-muted-foreground">Notes sortie:</span> <span className="text-foreground italic">{data.dischargeNotes}</span></div>
                )}
                {data.dischargedAt && (
                  <div><span className="text-muted-foreground">Date:</span> <span className="text-foreground">{new Date(data.dischargedAt).toLocaleString("fr-FR")}</span></div>
                )}
              </div>
            </div>
          )}

          {/* Hospital notes (fallback) */}
          {data.notes && !observations.length && (
            <div className="mt-1 text-[9px]">
              <span className="text-muted-foreground">Notes:</span>
              <p className="text-foreground mt-0.5 italic">{data.notes}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}