/**
 * ============================================================================
 * RadarModule — Carte Tactique "God's Eye" (Radar Principal)
 * ============================================================================
 */

import { useState, useMemo, useCallback, useEffect } from "react";
import { type Unit, type SOSCall, type Structure, structureTypeLabels } from "@/types/models";
import type { ActiveRescuer } from "@/hooks/useActiveRescuers";
import { Layers, Eye, EyeOff, Radio, Building2, Cross, Shield, Flame, AlertCircle, Siren, Phone, FileWarning, Hospital, MapPin, ChevronDown, Search, X, Loader2, Signal, Map as MapIcon } from "lucide-react";
import { OPERATORS, RADIO_TYPES } from "@/lib/cellTowerAnalysis";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { UnitDetailPanel } from "./UnitDetailPanel";
import { CopyableCoordinates } from "./CopyableCoordinates";
import { RadarSearchBar, type PlaceGeometry } from "./RadarSearchBar";
import { CATEGORY_COLORS } from "@/lib/radarMarkers";
import { MapboxRadar, type ContextCirclesConfig, type SpecializedRadiiConfig } from "./MapboxRadar";
import { GodsEyeIntelCard, type IntelTarget } from "./GodsEyeIntelCard";
import { ProximityTerminal } from "./ProximityTerminal";
import { RouteInfoPanel, type RouteResult } from "./RouteInfoPanel";
import { RouteDetailPanel } from "./RouteDetailPanel";
import { ContextAnalysisPanel } from "./ContextAnalysisPanel";
import { SpecializedRadiusControl, type SpecializedRadii } from "./SpecializedRadiusControl";
import { MultiRouteAnalyzer } from "./MultiRouteAnalyzer";
import { AvenueIntelPanel } from "./AvenueIntelPanel";
import { useContextAnalysis, type ContextAnalysisResult } from "@/hooks/useContextAnalysis";
import { useAvenueAnalysis, type AvenueAnalysisResult } from "@/hooks/useAvenueAnalysis";
import { useDispatchRecommendation, type DispatchRecommendation } from "@/hooks/useDispatchRecommendation";
import type { DBSignalement } from "@/hooks/useSupabaseData";
import { useCellTowers, type BBox } from "@/hooks/useCellTowers";

export interface EnrichedFlyToTarget {
  lng: number;
  lat: number;
  zoom?: number;
  targetType?: "unit" | "citizen" | "structure" | "sos" | "coordinates" | "place";
  targetId?: string;
  targetLabel?: string;
  targetSublabel?: string;
  placeGeometry?: PlaceGeometry;
}

interface RadarModuleProps {
  units: Unit[];
  sosCalls: SOSCall[];
  structures: Structure[];
  signalements?: DBSignalement[];
  incidents?: Array<{ id: string; location_lat: number | null; location_lng: number | null; priority: string; status: string; commune?: string | null }>;
  activeRescuers?: ActiveRescuer[];
  onSelectCall: (call: SOSCall) => void;
  onNavigateModule?: (module: string, id?: string) => void;
  onCallUnit?: (unit: Unit, type: "audio" | "video") => void;
  onLocateUnit?: (unit: Unit) => void;
  focusedStructure?: Structure | null;
  onClearFocus?: () => void;
  flyToTarget?: EnrichedFlyToTarget | null;
  resetKey?: number;
}

const KINSHASA_COMMUNES = [
  "Bandalungwa", "Barumbu", "Bumbu", "Gombe", "Kalamu", "Kasa-Vubu",
  "Kimbanseke", "Kinshasa", "Kintambo", "Kisenso", "Lemba", "Limete",
  "Lingwala", "Makala", "Maluku", "Masina", "Matete", "Mont-Ngafula",
  "Ndjili", "Ngaba", "Ngaliema", "Ngiri-Ngiri", "Nsele", "Selembao",
];

const unitLabelMap = { police: "Police", pompier: "Pompier", medical: "Médical" };
const statusLabelMap: Record<string, string> = {
  available: "Disponible", en_intervention: "En intervention",
  en_patrouille: "En patrouille", en_pause: "En pause", hors_ligne: "Hors ligne",
};

export function RadarModule({ units, sosCalls, structures, signalements = [], incidents = [], activeRescuers = [], onSelectCall, onNavigateModule, onCallUnit, onLocateUnit, focusedStructure, onClearFocus, flyToTarget, resetKey }: RadarModuleProps) {
  const [layers, setLayers] = useState({
    units: true, sos: true, structures: true, signalements: true,
    rescuers: true,
    sectors: false, healthZones: false, heatmap: false, traffic: false,
    cellTowers: false, cellHeatmap: false, cellDominance: false,
  });
  const [viewportBBox, setViewportBBox] = useState<BBox | null>(null);
  const [currentZoom, setCurrentZoom] = useState(12);
  const cellLayersEnabled = layers.cellTowers || layers.cellHeatmap || layers.cellDominance;
  const { towers: cellTowersData, loading: cellTowersLoading, towerCount, error: cellTowersError, meta: cellTowersMeta } = useCellTowers(cellLayersEnabled, viewportBBox, currentZoom);
  const [operatorFilters, setOperatorFilters] = useState<string[]>([]);
  const [radioFilters, setRadioFilters] = useState<string[]>([]);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [selectedStructureId, setSelectedStructureId] = useState<string | null>(
    focusedStructure?.id || null
  );
  const [communeFilter, setCommuneFilter] = useState("");
  const [communeDropdownOpen, setCommuneDropdownOpen] = useState(false);
  const [communeSearch, setCommuneSearch] = useState("");
  const [searchFlyTo, setSearchFlyTo] = useState<EnrichedFlyToTarget | null>(null);
  const [intelTarget, setIntelTarget] = useState<IntelTarget | null>(null);
  const [proximityTarget, setProximityTarget] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [proximityRadius, setProximityRadius] = useState(5);
  const [routeRequest, setRouteRequest] = useState<{ fromLat: number; fromLng: number; toLat: number; toLng: number; label: string } | null>(null);
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [routeInfoPos, setRouteInfoPos] = useState<{ x: number; y: number } | null>(null);
  const [routeDetailPos, setRouteDetailPos] = useState<{ x: number; y: number } | null>(null);
  const [selectedAltIndex, setSelectedAltIndex] = useState<number | null>(null);
  const [cleanupKey, setCleanupKey] = useState(0);

  // Context analysis states
  const [contextAnalysis, setContextAnalysis] = useState<ContextAnalysisResult | null>(null);
  const [contextCircles, setContextCircles] = useState<ContextCirclesConfig | null>(null);
  const [specializedRadii, setSpecializedRadii] = useState<SpecializedRadii>({ medical: false, police: false, pompier: false });
  const [showSpecializedControls, setShowSpecializedControls] = useState(false);
  const [orchestrationTimers, setOrchestrationTimers] = useState<number[]>([]);
  const { analyzeContextAroundPoint } = useContextAnalysis();

  // Avenue intelligence states
  const [avenueAnalysis, setAvenueAnalysis] = useState<AvenueAnalysisResult | null>(null);
  const [showAvenuePanel, setShowAvenuePanel] = useState(false);
  const [corridorWidth, setCorridorWidth] = useState(100);
  const [dispatchRecommendation, setDispatchRecommendation] = useState<DispatchRecommendation | null>(null);
  const { analyzeAvenue } = useAvenueAnalysis();
  const { recommend } = useDispatchRecommendation();

  const isTargetActive = intelTarget !== null || proximityTarget !== null || routeRequest !== null || contextCircles !== null || avenueAnalysis !== null;

  // Reset all overlays when resetKey changes (sidebar re-click on "Radar")
  useEffect(() => {
    if (resetKey === undefined || resetKey === 0) return;
    setProximityTarget(null);
    setIntelTarget(null);
    setRouteRequest(null);
    setRouteResult(null);
    setSearchFlyTo(null);
    setSelectedAltIndex(null);
    setSelectedUnitId(null);
    setSelectedStructureId(null);
    setRouteInfoPos(null);
    setRouteDetailPos(null);
    setContextAnalysis(null);
    setContextCircles(null);
    setShowSpecializedControls(false);
    setSpecializedRadii({ medical: false, police: false, pompier: false });
    setAvenueAnalysis(null);
    setShowAvenuePanel(false);
    setDispatchRecommendation(null);
  }, [resetKey]);

  // Helper to reset all overlays before a new search
  const resetAll = useCallback(() => {
    orchestrationTimers.forEach(t => clearTimeout(t));
    setOrchestrationTimers([]);
    setProximityTarget(null);
    setIntelTarget(null);
    setRouteRequest(null);
    setRouteResult(null);
    setSearchFlyTo(null);
    setSelectedAltIndex(null);
    setSelectedUnitId(null);
    setSelectedStructureId(null);
    setRouteInfoPos(null);
    setRouteDetailPos(null);
    setContextAnalysis(null);
    setContextCircles(null);
    setShowSpecializedControls(false);
    setSpecializedRadii({ medical: false, police: false, pompier: false });
    setAvenueAnalysis(null);
    setShowAvenuePanel(false);
    setDispatchRecommendation(null);
    setCleanupKey(k => k + 1);
  }, [orchestrationTimers]);

  if (focusedStructure && selectedStructureId !== focusedStructure.id) {
    setSelectedStructureId(focusedStructure.id);
    setSelectedUnitId(null);
    if (onClearFocus) onClearFocus();
  }

  const selectedUnit = units.find(u => u.id === selectedUnitId) || null;
  const selectedStructure = structures.find(s => s.id === selectedStructureId) || null;

  const handleSelectUnit = useCallback((id: string | null) => {
    setSelectedUnitId(id);
    if (id) {
      const unit = units.find(u => u.id === id);
      if (unit) {
        setIntelTarget({ targetType: "unit", targetId: unit.id, targetLabel: unit.callsign, targetSublabel: unit.agentName, lat: unit.lat, lng: unit.lng });
      }
    }
  }, [units]);

  const handleSelectStructure = useCallback((id: string | null) => {
    setSelectedStructureId(id);
    if (id) {
      const structure = structures.find(s => s.id === id);
      if (structure) {
        setIntelTarget({ targetType: "structure", targetId: structure.id, targetLabel: structure.name, targetSublabel: structure.phone, lat: structure.lat, lng: structure.lng });
      }
    }
  }, [structures]);

  const handleSelectCall = useCallback((call: SOSCall) => {
    onSelectCall(call);
    setIntelTarget({ targetType: "sos", targetId: call.id, targetLabel: call.citizenName, targetSublabel: call.type, lat: call.lat, lng: call.lng });
  }, [onSelectCall]);

  const toggleLayer = (key: keyof typeof layers) => {
    setLayers(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="h-full flex">
      <div className="flex-1 relative overflow-hidden">
        <MapboxRadar
          units={units}
          sosCalls={sosCalls}
          structures={structures}
          signalements={signalements}
          incidents={incidents}
          activeRescuers={activeRescuers}
          layers={layers}
          selectedUnitId={selectedUnitId}
          selectedStructureId={selectedStructureId}
          onSelectUnit={handleSelectUnit}
          onSelectStructure={handleSelectStructure}
          onSelectCall={handleSelectCall}
          onNavigateModule={onNavigateModule}
          onPlaceTargeted={(lat, lng, label) => setProximityTarget({ lat, lng, label })}
          flyToTarget={searchFlyTo || flyToTarget}
          communeFilter={communeFilter}
          isTargetActive={isTargetActive}
          proximityTarget={proximityTarget}
          proximityRadius={proximityRadius}
          routeRequest={routeRequest}
          onRouteResult={setRouteResult}
          selectedAlternativeIndex={selectedAltIndex}
          cleanupKey={cleanupKey}
          contextCircles={contextCircles}
          specializedRadii={specializedRadii}
          avenueAnalysis={avenueAnalysis}
          corridorWidth={corridorWidth}
          cellTowers={cellTowersData}
          cellHeatmapVisible={layers.cellHeatmap}
          cellDominanceVisible={layers.cellDominance}
          operatorFilters={operatorFilters}
          radioFilters={radioFilters}
          onViewportChange={(bbox, z) => { setViewportBBox(bbox); if (z !== undefined) setCurrentZoom(z); }}
        />

        {/* Avenue Intel Panel */}
        {showAvenuePanel && (
          <AvenueIntelPanel
            analysis={avenueAnalysis}
            dispatch={dispatchRecommendation}
            onClose={() => { setShowAvenuePanel(false); setAvenueAnalysis(null); setDispatchRecommendation(null); }}
            corridorWidth={corridorWidth}
            onCorridorWidthChange={(w) => {
              setCorridorWidth(w);
              if (avenueAnalysis) {
                const updated = analyzeAvenue(avenueAnalysis.name, avenueAnalysis.coordinates, units, structures, incidents, w);
                setAvenueAnalysis(updated);
              }
            }}
          />
        )}

        {/* Context Analysis Panel */}
        <ContextAnalysisPanel
          analysis={contextAnalysis}
          onClose={() => setContextAnalysis(null)}
        />

        {/* Specialized Radius Controls */}
        <SpecializedRadiusControl
          radii={specializedRadii}
          onToggle={(type) => setSpecializedRadii(prev => ({ ...prev, [type]: !prev[type] }))}
          visible={showSpecializedControls}
        />

        {/* Multi-Route Analyzer */}
        {routeResult && routeResult.alternatives && (
          <MultiRouteAnalyzer
            routes={[
              { duration: routeResult.duration, distance: routeResult.distance, congestionLevel: routeResult.congestionLevel },
              ...routeResult.alternatives,
            ]}
            onSelectRoute={setSelectedAltIndex}
            selectedIndex={selectedAltIndex}
            onClose={() => setSelectedAltIndex(null)}
            visible={routeResult.alternativesCount > 0}
          />
        )}

        {/* Proximity Terminal */}
        <ProximityTerminal
          target={proximityTarget}
          units={units}
          structures={structures}
          cellTowers={cellTowersData}
          onClose={() => { setProximityTarget(null); }}
          onSelectUnit={(id) => { handleSelectUnit(id); }}
          onSelectStructure={(id) => { handleSelectStructure(id); }}
          onNavigateModule={onNavigateModule}
          onRadiusChange={setProximityRadius}
          onRouteRequest={(fromLat, fromLng, toLat, toLng, label) => { setRouteRequest({ fromLat, fromLng, toLat, toLng, label }); setSelectedAltIndex(null); }}
        />

        {/* Route Info Panel — top right */}
        {routeResult && (
          <RouteInfoPanel
            result={routeResult}
            onClose={() => { setRouteRequest(null); setRouteResult(null); setRouteInfoPos(null); setSelectedAltIndex(null); }}
            onSelectAlternative={(idx) => setSelectedAltIndex(idx)}
            selectedAlternativeIndex={selectedAltIndex}
            initialPos={routeInfoPos}
            onPosChange={setRouteInfoPos}
          />
        )}

        {/* Route Detail Panel — operational intel */}
        {routeResult && routeRequest && (
          <RouteDetailPanel
            routeLabel={routeRequest.label}
            units={units}
            structures={structures}
            targetLat={routeRequest.fromLat}
            targetLng={routeRequest.fromLng}
            destLat={routeRequest.toLat}
            destLng={routeRequest.toLng}
            onClose={() => { setRouteRequest(null); setRouteResult(null); setRouteDetailPos(null); }}
            onNavigateModule={onNavigateModule}
            initialPos={routeDetailPos}
            onPosChange={setRouteDetailPos}
          />
        )}

        {/* God's Eye Intel Card overlay */}
        <GodsEyeIntelCard
          target={intelTarget}
          units={units}
          structures={structures}
          cellTowers={cellTowersData}
          onClose={() => { setIntelTarget(null); }}
          onNavigateModule={onNavigateModule}
          onCallUnit={onCallUnit}
          instant={!searchFlyTo}
        />

        {/* Top bar: title + search + commune filter */}
        <div className="absolute top-3 left-3 right-14 z-10 flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-card/90 backdrop-blur-sm px-3 py-1.5 border border-border pointer-events-none rounded flex-shrink-0">
            <Radio className="w-3.5 h-3.5 text-success animate-pulse" />
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">Radar — Kinshasa</span>
          </div>

          {/* Search bar */}
          <RadarSearchBar units={units} cellTowers={cellTowersData} onFlyTo={(lng, lat, zoom, targetType, targetId, targetLabel, targetSublabel, placeGeometry) => {
            // Reset all overlays before opening new ones
            resetAll();
            const searchKey = Date.now();
            setSearchFlyTo({ lng, lat, zoom, targetType: targetType as any, targetId, targetLabel, targetSublabel, placeGeometry });
            if (targetType && targetType !== "coordinates") {
              setIntelTarget({ targetType: targetType as IntelTarget["targetType"], targetId, targetLabel, targetSublabel, lat, lng, placeGeometry, searchKey });
            }
            // Auto-open Proximity Terminal for all search results
            setProximityTarget({ lat, lng, label: targetLabel || `${lat.toFixed(4)}, ${lng.toFixed(4)}` });

            // ── Context analysis orchestration for coordinates ──
            if (targetType === "coordinates" || !targetType) {
              const timers: number[] = [];
              // t+500ms: concentric circles
              timers.push(window.setTimeout(() => {
                setContextCircles({ lat, lng, radii: [2, 5, 10] });
              }, 500));
              // t+1000ms: context analysis panel
              timers.push(window.setTimeout(() => {
                const result = analyzeContextAroundPoint(lat, lng, units, structures, incidents);
                setContextAnalysis(result);
              }, 1000));
              // t+1500ms: specialized radius controls
              timers.push(window.setTimeout(() => {
                setShowSpecializedControls(true);
              }, 1500));
              setOrchestrationTimers(timers);
            }

            // ── Avenue intelligence orchestration ──
            if (placeGeometry?.type === "avenue" && placeGeometry.coordinates) {
              const timers: number[] = [];
              const avName = placeGeometry.placeName || targetLabel || "Avenue";
              const avCoords = placeGeometry.coordinates as [number, number][];
              // t+3000ms: analyze avenue + show corridor
              timers.push(window.setTimeout(() => {
                const result = analyzeAvenue(avName, avCoords, units, structures, incidents, corridorWidth);
                setAvenueAnalysis(result);
              }, 3000));
              // t+3500ms: show intel panel
              timers.push(window.setTimeout(() => {
                setShowAvenuePanel(true);
              }, 3500));
              // t+4500ms: dispatch recommendation
              timers.push(window.setTimeout(() => {
                const midIdx = Math.floor(avCoords.length / 2);
                const midPt = avCoords[midIdx];
                const rec = recommend(midPt[1], midPt[0], units, structures);
                setDispatchRecommendation(rec);
              }, 4500));
              setOrchestrationTimers(prev => [...prev, ...timers]);
            }

            setTimeout(() => setSearchFlyTo(null), 6000);
          }} />

          {/* Commune filter */}
          <div className="relative flex-shrink-0 ml-auto">
            <button
              onClick={() => { setCommuneDropdownOpen(!communeDropdownOpen); setCommuneSearch(""); }}
              className={cn(
                "flex items-center gap-1.5 text-[10px] h-7 px-2.5 font-medium bg-card/90 backdrop-blur-sm border rounded transition-colors",
                communeFilter ? "border-primary/50 text-primary bg-primary/5" : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              <MapPin className="w-3 h-3" />
              <span className="max-w-20 truncate">{communeFilter || "Commune"}</span>
              {communeFilter ? (
                <button onClick={(e) => { e.stopPropagation(); setCommuneFilter(""); setCommuneDropdownOpen(false); }} className="p-0.5 hover:bg-accent rounded">
                  <X className="w-2.5 h-2.5" />
                </button>
              ) : (
                <ChevronDown className="w-2.5 h-2.5" />
              )}
            </button>
            {communeDropdownOpen && (
              <div className="absolute top-full right-0 mt-1 bg-card border border-border shadow-lg rounded w-48 z-30 overflow-hidden">
                {/* Search input */}
                <div className="p-1.5 border-b border-border">
                  <div className="flex items-center gap-1.5 px-2 py-1 bg-accent/50 rounded">
                    <Search className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                    <input
                      type="text"
                      value={communeSearch}
                      onChange={e => setCommuneSearch(e.target.value)}
                      placeholder="Rechercher..."
                      autoFocus
                      className="flex-1 bg-transparent text-[10px] text-foreground placeholder:text-muted-foreground/50 outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  <button
                    onClick={() => { setCommuneFilter(""); setCommuneDropdownOpen(false); }}
                    className={cn("w-full text-left px-3 py-1.5 text-[10px] hover:bg-accent transition-colors",
                      !communeFilter ? "text-primary font-medium" : "text-muted-foreground"
                    )}
                  >
                    Toutes les communes
                  </button>
                  {KINSHASA_COMMUNES.filter(c => c.toLowerCase().includes(communeSearch.toLowerCase())).map(c => (
                    <button
                      key={c}
                      onClick={() => { setCommuneFilter(c); setCommuneDropdownOpen(false); }}
                      className={cn("w-full text-left px-3 py-1.5 text-[10px] hover:bg-accent transition-colors flex items-center gap-2",
                        communeFilter === c ? "bg-primary/10 text-primary font-medium border-l-2 border-primary" : "text-foreground"
                      )}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="w-72 border-l border-border flex flex-col bg-card">
        {selectedUnit ? (
          <UnitDetailPanel unit={selectedUnit} onClose={() => setSelectedUnitId(null)} onCallUnit={onCallUnit} onLocateUnit={onLocateUnit} />
        ) : selectedStructure ? (
          <div className="flex flex-col h-full overflow-y-auto">
            <div className="p-3 border-b border-border">
              <div className="flex items-center justify-between mb-2">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Structure Sélectionnée</div>
                <button onClick={() => setSelectedStructureId(null)} className="text-[9px] text-muted-foreground hover:text-foreground">✕</button>
              </div>
              <div className="text-sm font-semibold text-foreground">{selectedStructure.name}</div>
              <div className="text-[10px] text-muted-foreground mt-0.5">{structureTypeLabels[selectedStructure.type]}</div>
            </div>
            <div className="p-3 space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-muted-foreground">Adresse</span><span className="text-foreground text-right max-w-[55%]">{selectedStructure.address}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Téléphone</span><span className="text-foreground font-mono">{selectedStructure.phone}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Horaires</span><span className="text-foreground">{selectedStructure.operatingHours}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Contact</span><span className="text-foreground">{selectedStructure.contactPerson}</span></div>
              {selectedStructure.availableBeds !== undefined && (
                <div className="flex justify-between"><span className="text-muted-foreground">Lits dispo</span><span className="text-success font-semibold">{selectedStructure.availableBeds}</span></div>
              )}
              <div className="flex justify-between items-center"><span className="text-muted-foreground">GPS</span><CopyableCoordinates lat={selectedStructure.lat} lng={selectedStructure.lng} className="text-[10px]" /></div>
            </div>
            <div className="p-3 border-t border-border">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Spécialités</div>
              <div className="flex flex-wrap gap-1">
                {selectedStructure.specialties.map(s => (
                  <span key={s} className="text-[9px] px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded">{s}</span>
                ))}
              </div>
            </div>
            <div className="p-3 border-t border-border">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Équipements</div>
              <div className="flex flex-wrap gap-1">
                {selectedStructure.equipment.map(eq => (
                  <span key={eq} className="text-[9px] px-1.5 py-0.5 bg-accent text-foreground border border-border rounded">{eq}</span>
                ))}
              </div>
            </div>
            <div className="p-3 border-t border-border">
              <button
                onClick={() => onNavigateModule?.("structures", selectedStructure.id)}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors rounded">
                Accéder à la structure →
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="p-2.5 border-b border-border">
              <div className="flex items-center gap-1.5 mb-1.5">
                <Layers className="w-3 h-3 text-muted-foreground" />
                <span className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Couches</span>
              </div>
              <div className="space-y-0.5">
                {Object.entries(layers).map(([key, enabled]) => {
                  const LAYER_LABELS: Record<string, string> = {
                    units: "Unités", sos: "Signaux SOS", structures: "Structures", signalements: "Signalements",
                    rescuers: "Secouristes", sectors: "Secteurs", healthZones: "Zones de santé",
                    heatmap: "Zones chaleur", traffic: "Trafic",
                    cellTowers: "Antennes 📡", cellHeatmap: "Couverture réseau", cellDominance: "Zones opérateur",
                  };
                  const isCellSub = key === "cellHeatmap" || key === "cellDominance";
                  return (
                    <button
                      key={key}
                      onClick={() => toggleLayer(key as keyof typeof layers)}
                      className={cn(
                        "w-full flex items-center justify-between px-2 py-1 text-[11px] hover:bg-accent transition-colors rounded",
                        isCellSub && "pl-5"
                      )}
                    >
                      <span className="text-foreground/80 flex items-center gap-1">
                        {isCellSub && <Signal className="w-2.5 h-2.5 text-muted-foreground" />}
                        {LAYER_LABELS[key] || key}
                        {key === "cellTowers" && cellTowersLoading && <Loader2 className="w-2.5 h-2.5 animate-spin text-muted-foreground" />}
                        {key === "cellTowers" && enabled && towerCount > 0 && !cellTowersLoading && (
                          <span className="text-[8px] text-muted-foreground font-mono">
                            ({towerCount}){cellTowersMeta?.fromCache ? " 💾" : ""}{cellTowersMeta?.quotaExhausted ? " ⚠️" : ""}
                          </span>
                        )}
                        {key === "cellTowers" && enabled && cellTowersError && !cellTowersLoading && !cellTowersMeta?.fromCache && (
                          <span className="text-[8px] text-destructive font-mono truncate max-w-24">⚠ {cellTowersError.slice(0, 30)}</span>
                        )}
                        {key === "cellTowers" && enabled && cellTowersMeta?.quotaExhausted && (
                          <span className="text-[8px] text-amber-500 font-mono">quota épuisé</span>
                        )}
                      </span>
                      {enabled ? <Eye className="w-3 h-3 text-primary" /> : <EyeOff className="w-3 h-3 text-muted-foreground" />}
                    </button>
                  );
                })}
              </div>

              {/* Operator + Radio filters (visible when cell layers active) */}
              {(layers.cellTowers || layers.cellHeatmap || layers.cellDominance) && (
                <div className="mt-2 pt-2 border-t border-border/50 space-y-1.5">
                  <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold px-1">Filtres opérateur</div>
                  <div className="flex flex-wrap gap-1 px-1">
                    {OPERATORS.map(op => {
                      const active = operatorFilters.length === 0 || operatorFilters.includes(op.name);
                      return (
                        <button
                          key={op.name}
                          onClick={() => {
                            setOperatorFilters(prev => {
                              if (prev.length === 0) return [op.name];
                              if (prev.includes(op.name)) {
                                const next = prev.filter(n => n !== op.name);
                                return next.length === 0 ? [] : next;
                              }
                              return [...prev, op.name];
                            });
                          }}
                          className={cn(
                            "px-1.5 py-0.5 text-[8px] font-semibold rounded-full border transition-colors",
                            active
                              ? "border-current opacity-100"
                              : "border-border opacity-40 hover:opacity-70"
                          )}
                          style={{ color: op.color, borderColor: active ? op.color : undefined }}
                        >
                          {op.name}
                        </button>
                      );
                    })}
                    {operatorFilters.length > 0 && (
                      <button onClick={() => setOperatorFilters([])} className="px-1 py-0.5 text-[7px] text-muted-foreground hover:text-foreground">✕ Tous</button>
                    )}
                  </div>
                  <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold px-1 mt-1">Technologie</div>
                  <div className="flex gap-1 px-1">
                    {RADIO_TYPES.map(r => {
                      const active = radioFilters.length === 0 || radioFilters.includes(r);
                      return (
                        <button
                          key={r}
                          onClick={() => {
                            setRadioFilters(prev => {
                              if (prev.length === 0) return [r];
                              if (prev.includes(r)) {
                                const next = prev.filter(n => n !== r);
                                return next.length === 0 ? [] : next;
                              }
                              return [...prev, r];
                            });
                          }}
                          className={cn(
                            "px-1.5 py-0.5 text-[8px] font-mono font-semibold rounded border transition-colors",
                            active ? "bg-primary/15 text-primary border-primary/30" : "text-muted-foreground border-border opacity-50 hover:opacity-80"
                          )}
                        >
                          {r}
                        </button>
                      );
                    })}
                    {radioFilters.length > 0 && (
                      <button onClick={() => setRadioFilters([])} className="px-1 py-0.5 text-[7px] text-muted-foreground hover:text-foreground">✕ Tous</button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="p-2.5">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                  Unités Actives ({units.filter(u => u.status !== "hors_ligne").length})
                </div>
                <div className="space-y-0.5">
                  {units.filter(u => u.status !== "hors_ligne").map(unit => (
                    <button
                      key={unit.id}
                      onClick={() => { setSelectedUnitId(unit.id); setSelectedStructureId(null); }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-accent transition-colors cursor-pointer text-left rounded"
                    >
                      <div className="w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1" style={{ backgroundColor: CATEGORY_COLORS[unit.type as keyof typeof CATEGORY_COLORS] || CATEGORY_COLORS.medical }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-foreground truncate font-mono tracking-wide">{unit.callsign}</div>
                        <div className="text-[9px] text-muted-foreground/60 leading-tight">{unit.agentName}</div>
                      </div>
                      <div className="flex-shrink-0 text-right">
                        <div className={cn(
                          "text-[9px] font-medium",
                          unit.status === "available" ? "text-success" : unit.status === "en_intervention" ? "text-warning" : unit.status === "en_patrouille" ? "text-primary" : "text-muted-foreground"
                        )}>
                          {statusLabelMap[unit.status]}
                        </div>
                        <div className="text-[9px] text-muted-foreground/40 font-mono">{unit.battery}%</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Secouristes actifs en temps réel */}
              {activeRescuers.length > 0 && (
                <div className="p-2.5 border-t border-border">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                      Secouristes Terrain ({activeRescuers.length})
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {activeRescuers.map(r => {
                      const rescuerStatusLabel = r.status === "active" ? "Actif" : r.status === "en_intervention" ? "En intervention" : r.status === "en_route" ? "En route" : r.status === "offline" ? "Hors ligne" : r.status || "Actif";
                      const rescuerStatusColor = r.status === "active" ? "text-success" : r.status === "en_intervention" ? "text-warning" : r.status === "en_route" ? "text-primary" : "text-muted-foreground";
                      return (
                        <div key={r.id} className="flex items-center gap-2 px-2 py-1.5 text-left rounded hover:bg-accent/50 transition-colors">
                          <div className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-success animate-pulse" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-medium text-foreground truncate">{r.display_name || `${r.user_id.slice(0, 8)}…`}</div>
                            <div className="text-[9px] text-muted-foreground/60">
                              {r.speed != null && r.speed > 0 ? `${r.speed.toFixed(0)} km/h` : "Stationnaire"}
                            </div>
                          </div>
                          <div className="flex-shrink-0 text-right">
                            <div className={cn("text-[9px] font-medium", rescuerStatusColor)}>{rescuerStatusLabel}</div>
                            {r.battery != null && <div className="text-[9px] text-muted-foreground/40 font-mono">🔋{r.battery}%</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="p-2.5 border-t border-border">
              <div className="flex items-center gap-3 text-[9px] text-muted-foreground flex-wrap">
                <div className="flex items-center gap-1.5"><Shield className="w-3 h-3 text-police" /> Police</div>
                <div className="flex items-center gap-1.5"><Flame className="w-3 h-3 text-pompier" /> Pompier</div>
                <div className="flex items-center gap-1.5"><Hospital className="w-3 h-3 text-medical" /> Médical</div>
                <div className="flex items-center gap-1.5"><Building2 className="w-3 h-3 text-success" /> Structure</div>
                <div className="flex items-center gap-1.5"><Phone className="w-3 h-3 text-critical" /> SOS</div>
                <div className="flex items-center gap-1.5"><FileWarning className="w-3 h-3 text-warning" /> Signalement</div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
