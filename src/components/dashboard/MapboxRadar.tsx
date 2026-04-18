/**
 * ============================================================================
 * MapboxRadar — Carte Mapbox GL JS avec couches natives GPU-rendered
 * ============================================================================
 *
 * Tous les marqueurs (unités, SOS, structures, signalements) sont rendus
 * via des couches natives Mapbox (symbol / circle) alimentées par des
 * sources GeoJSON. Cela garantit un rendu GPU synchronisé avec les tuiles
 * de la carte — zéro décalage lors du pan/zoom.
 * ============================================================================
 */

import { useRef, useEffect, useState, useCallback } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { type Unit, type SOSCall, type Structure, type CellTower, structureTypeLabels } from "@/types/models";
import { getOperatorInfo, getSignalQuality, getReliability } from "@/hooks/useCellTowers";
import { buildHeatmapFeatures, computeDominanceGrid } from "@/lib/cellTowerAnalysis";
import type { ActiveRescuer } from "@/hooks/useActiveRescuers";
import type { PlaceGeometry } from "./RadarSearchBar";
import type { AvenueAnalysisResult } from "@/hooks/useAvenueAnalysis";
import { CATEGORY_COLORS, type MarkerCategory } from "@/lib/radarMarkers";
import { useTheme } from "@/contexts/ThemeContext";
import type { DBSignalement } from "@/hooks/useSupabaseData";
import kinshasaSectors from "@/data/kinshasa-sectors.json";
import healthZonesData from "@/data/kinshasa-health-zones.json";
import { Skeleton } from "@/components/ui/skeleton";
import { LocateFixed } from "lucide-react";
import { MapRadarLegend } from "./MapRadarLegend";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { getMapboxAccessToken } from "@/config/mapbox";

// ─── Icônes de structures (imports ES6) ─────────────────────────────────────
import hospitalIcon from "@/assets/markers/hospital.png";
import fireStationIcon from "@/assets/markers/fire-station.png";
import policeIcon from "@/assets/markers/police.png";
import ambulanceIcon from "@/assets/markers/ambulance.png";
import pharmacyIcon from "@/assets/markers/pharmacy.png";
import maternityIcon from "@/assets/markers/maternity.png";
import healthCenterIcon from "@/assets/markers/health-center.png";

const MAPBOX_TOKEN = getMapboxAccessToken();
const DARK_STYLE = "mapbox://styles/shakadeum/cmn9lhztg004f01qxb2rm4ban";
const LIGHT_STYLE = "mapbox://styles/mapbox/light-v11";
const KINSHASA_CENTER: [number, number] = [15.3222, -4.3250];

interface RouteResultData {
  duration: number;
  distance: number;
  label: string;
  alternativesCount: number;
  congestionLevel: "low" | "moderate" | "heavy" | "severe";
  congestionPercent: { low: number; moderate: number; heavy: number; severe: number };
  alternatives: Array<{ duration: number; distance: number; congestionLevel: string }>;
  walkingDuration?: number;
  walkingDistance?: number;
}

export interface ContextCirclesConfig {
  lat: number;
  lng: number;
  radii: number[];
}

export interface SpecializedRadiiConfig {
  medical: boolean;
  police: boolean;
  pompier: boolean;
}

interface MapboxRadarProps {
  units: Unit[];
  sosCalls: SOSCall[];
  structures: Structure[];
  signalements?: DBSignalement[];
  incidents?: Array<{ id: string; location_lat: number | null; location_lng: number | null; priority: string; status: string; commune?: string | null }>;
  activeRescuers?: ActiveRescuer[];
  layers: { units: boolean; sos: boolean; structures: boolean; signalements?: boolean; rescuers?: boolean; heatmap?: boolean; sectors?: boolean; healthZones?: boolean; cellTowers?: boolean };
  selectedUnitId: string | null;
  selectedStructureId: string | null;
  onSelectUnit: (id: string | null) => void;
  onSelectStructure: (id: string | null) => void;
  onSelectCall: (call: SOSCall) => void;
  onNavigateModule?: (module: string, id?: string) => void;
  onPlaceTargeted?: (lat: number, lng: number, label: string) => void;
  flyToTarget?: { lng: number; lat: number; zoom?: number; placeGeometry?: PlaceGeometry } | null;
  communeFilter?: string;
  renderSearchBar?: (flyTo: (lng: number, lat: number, zoom?: number) => void) => React.ReactNode;
  isTargetActive?: boolean;
  proximityTarget?: { lat: number; lng: number; label: string } | null;
  proximityRadius?: number;
  routeRequest?: { fromLat: number; fromLng: number; toLat: number; toLng: number; label: string } | null;
  onRouteResult?: (result: RouteResultData | null) => void;
  selectedAlternativeIndex?: number | null;
  cleanupKey?: number;
  contextCircles?: ContextCirclesConfig | null;
  specializedRadii?: SpecializedRadiiConfig | null;
  avenueAnalysis?: AvenueAnalysisResult | null;
  corridorWidth?: number;
  cellTowers?: CellTower[];
  cellHeatmapVisible?: boolean;
  cellDominanceVisible?: boolean;
  operatorFilters?: string[];
  radioFilters?: string[];
  onViewportChange?: (bbox: { latmin: number; latmax: number; lonmin: number; lonmax: number }, zoom?: number) => void;
}

const STATUS_LABELS: Record<string, string> = {
  available: "Disponible", en_intervention: "En intervention", en_patrouille: "En patrouille",
  en_pause: "En pause", hors_ligne: "Hors ligne",
};

const SIGNALEMENT_COLORS: Record<string, string> = {
  urgence_medicale: "#E87C1E",
  accident: "#DA1E28",
  incendie: "#FF6B35",
  agression: "#BE185D",
  vol: "#7C3AED",
  infrastructure: "#0EA5E9",
  environnement: "#10B981",
  autre: "#6B7280",
};

/** Map des icônes PNG par type de structure */
const STRUCTURE_ICON_MAP: Record<string, string> = {
  hopital: hospitalIcon,
  centre_sante: healthCenterIcon,
  maternite: maternityIcon,
  pharmacie: pharmacyIcon,
  police: policeIcon,
  pompier: fireStationIcon,
  base_emu: ambulanceIcon,
};

const STRUCTURE_ICON_NAMES = Object.keys(STRUCTURE_ICON_MAP);

// ─── Popups HTML ────────────────────────────────────────────────────────────

function unitPopupHTML(unit: Unit): string {
  const statusColors: Record<string, string> = {
    available: "#22c55e", en_intervention: "#f59e0b", en_patrouille: "#3b82f6", en_pause: "#6b7280", hors_ligne: "#ef4444",
  };
  const typeLabels: Record<string, string> = { police: "Police", pompier: "Pompier", medical: "Médical" };
  return `<div style="font-family:'IBM Plex Sans',sans-serif;min-width:200px;padding:4px;">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
      <div style="font-size:11px;font-weight:600;color:#888;">${typeLabels[unit.type] || unit.type}</div>
      <div>
        <div style="font-size:12px;font-weight:700;font-family:'IBM Plex Mono',monospace;letter-spacing:0.5px;">${unit.callsign}</div>
        <div style="font-size:9px;color:#888;">${unit.agentName}</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:9px;">
      <div style="display:flex;align-items:center;gap:4px;">
        <span style="width:6px;height:6px;border-radius:50%;background:${statusColors[unit.status] || '#666'};"></span>
        <span style="color:${statusColors[unit.status] || '#666'};font-weight:600;">${STATUS_LABELS[unit.status] || unit.status}</span>
      </div>
      <div style="text-align:right;color:#888;">🔋 ${unit.battery}% · ${unit.network}</div>
    </div>
    ${unit.vehiclePlate ? `<div style="font-size:8px;color:#666;margin-top:4px;">🚗 ${unit.vehicleType || ""} · ${unit.vehiclePlate}</div>` : ""}
    <div style="margin-top:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.1);">
      <div style="font-size:8px;color:#888;font-family:'IBM Plex Mono',monospace;">${(unit.lat ?? 0).toFixed(4)}°, ${(unit.lng ?? 0).toFixed(4)}°</div>
    </div>
    <button onclick="window.__radarNavigate && window.__radarNavigate('fleet','${unit.id}')" style="margin-top:6px;width:100%;padding:4px 8px;background:hsl(214,84%,56%);color:white;border:none;font-size:9px;font-weight:600;cursor:pointer;border-radius:3px;">Accéder à l'unité →</button>
  </div>`;
}

function sosPopupHTML(call: SOSCall): string {
  return `<div style="font-family:'IBM Plex Sans',sans-serif;min-width:200px;padding:4px;">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
      <div style="width:28px;height:28px;background:hsla(0,72%,51%,0.15);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;">🚨</div>
      <div>
        <div style="font-size:12px;font-weight:700;color:#ef4444;">SIGNAL SOS</div>
        <div style="font-size:9px;color:#888;">${call.id}</div>
      </div>
    </div>
    <div style="display:grid;gap:3px;font-size:9px;">
      <div><span style="color:#888;">Citoyen:</span> <strong>${call.citizenName}</strong></div>
      <div><span style="color:#888;">Tél:</span> <span style="font-family:'IBM Plex Mono',monospace;">${call.phone}</span></div>
      <div><span style="color:#888;">Type:</span> ${call.type === "video" ? "📹 Vidéo" : "🎤 Audio"}</div>
    </div>
    <div style="margin-top:4px;font-size:8px;color:#888;font-family:'IBM Plex Mono',monospace;">${(call.lat ?? 0).toFixed(4)}°, ${(call.lng ?? 0).toFixed(4)}°</div>
    <button onclick="window.__radarNavigate && window.__radarNavigate('callcenter','${call.id}')" style="margin-top:6px;width:100%;padding:4px 8px;background:#ef4444;color:white;border:none;font-size:9px;font-weight:600;cursor:pointer;border-radius:3px;">Prendre en charge →</button>
  </div>`;
}

function structurePopupHTML(structure: Structure): string {
  return `<div style="font-family:'IBM Plex Sans',sans-serif;min-width:220px;padding:4px;">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
      <div>
        <div style="font-size:11px;font-weight:700;">${structure.name}</div>
        <div style="font-size:9px;color:#888;">${structureTypeLabels[structure.type]}</div>
      </div>
    </div>
    <div style="display:grid;gap:3px;font-size:9px;">
      <div><span style="color:#888;">📍</span> ${structure.address}</div>
      <div><span style="color:#888;">📞</span> <span style="font-family:'IBM Plex Mono',monospace;">${structure.phone}</span></div>
      <div><span style="color:#888;">🕐</span> ${structure.operatingHours}</div>
      ${structure.contactPerson ? `<div><span style="color:#888;">👤</span> ${structure.contactPerson}</div>` : ""}
      ${structure.availableBeds !== undefined ? `<div><span style="color:#22c55e;font-weight:600;">🛏️ ${structure.availableBeds} lits disponibles</span> / ${structure.capacity}</div>` : ""}
    </div>
    ${structure.specialties.length > 0 ? `<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:2px;">${structure.specialties.slice(0, 4).map(s => `<span style="font-size:7px;padding:1px 4px;background:hsla(214,84%,56%,0.15);color:hsl(214,84%,56%);border-radius:2px;">${s}</span>`).join("")}</div>` : ""}
    <div style="margin-top:4px;font-size:8px;color:#888;font-family:'IBM Plex Mono',monospace;">${(structure.lat ?? 0).toFixed(4)}°, ${(structure.lng ?? 0).toFixed(4)}°</div>
    <button onclick="window.__radarNavigate && window.__radarNavigate('structures','${structure.id}')" style="margin-top:6px;width:100%;padding:4px 8px;background:hsl(214,84%,56%);color:white;border:none;font-size:9px;font-weight:600;cursor:pointer;border-radius:3px;">Accéder à la structure →</button>
  </div>`;
}

function signalementPopupHTML(sig: DBSignalement): string {
  const color = SIGNALEMENT_COLORS[sig.category] || SIGNALEMENT_COLORS.autre;
  const priorityColors: Record<string, string> = { critique: "#ef4444", haute: "#f59e0b", moyenne: "#3b82f6", basse: "#6b7280" };
  return `<div style="font-family:'IBM Plex Sans',sans-serif;min-width:200px;padding:4px;">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
      <div style="width:20px;height:20px;background:${color};border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;color:white;font-weight:700;">!</div>
      <div>
        <div style="font-size:11px;font-weight:700;">${sig.title}</div>
        <div style="font-size:9px;color:#888;">${sig.reference}</div>
      </div>
    </div>
    <div style="display:grid;gap:3px;font-size:9px;">
      <div><span style="color:#888;">Catégorie:</span> <span style="color:${color};font-weight:600;">${sig.category}</span></div>
      <div><span style="color:#888;">Priorité:</span> <span style="color:${priorityColors[sig.priority] || '#888'};font-weight:600;">${sig.priority}</span></div>
      <div><span style="color:#888;">Statut:</span> ${sig.status}</div>
      ${sig.citizen_name ? `<div><span style="color:#888;">Signalé par:</span> ${sig.citizen_name}</div>` : ""}
      ${sig.commune ? `<div><span style="color:#888;">Commune:</span> ${sig.commune}</div>` : ""}
    </div>
    <button onclick="window.__radarNavigate && window.__radarNavigate('signalements','${sig.id}')" style="margin-top:6px;width:100%;padding:4px 8px;background:${color};color:white;border:none;font-size:9px;font-weight:600;cursor:pointer;border-radius:3px;">Voir le signalement →</button>
  </div>`;
}

// ─── SVG icon generation for unit types ─────────────────────────────────────

function createUnitIconImage(type: string, color: string, size: number = 48): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // Background circle
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(15,15,25,0.9)";
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Icon
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const cx = size / 2;
  const cy = size / 2;
  const s = size * 0.28;

  if (type === "police") {
    // Shield
    ctx.beginPath();
    ctx.moveTo(cx, cy - s);
    ctx.lineTo(cx - s * 0.8, cy - s * 0.5);
    ctx.lineTo(cx - s * 0.8, cy + s * 0.2);
    ctx.quadraticCurveTo(cx, cy + s, cx, cy + s);
    ctx.quadraticCurveTo(cx, cy + s, cx + s * 0.8, cy + s * 0.2);
    ctx.lineTo(cx + s * 0.8, cy - s * 0.5);
    ctx.closePath();
    ctx.stroke();
  } else if (type === "pompier") {
    // Flame
    ctx.beginPath();
    ctx.moveTo(cx, cy - s);
    ctx.quadraticCurveTo(cx + s * 0.5, cy - s * 0.2, cx + s * 0.3, cy + s * 0.3);
    ctx.quadraticCurveTo(cx, cy + s * 0.1, cx, cy + s);
    ctx.quadraticCurveTo(cx, cy + s * 0.1, cx - s * 0.3, cy + s * 0.3);
    ctx.quadraticCurveTo(cx - s * 0.5, cy - s * 0.2, cx, cy - s);
    ctx.stroke();
  } else {
    // Medical cross
    const w = s * 0.3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 0.7);
    ctx.lineTo(cx, cy + s * 0.7);
    ctx.moveTo(cx - s * 0.7, cy);
    ctx.lineTo(cx + s * 0.7, cy);
    ctx.stroke();
  }

  return ctx.getImageData(0, 0, size, size);
}

// ─── Composant principal ────────────────────────────────────────────────────

// Palette de couleurs distinctes par commune (24 communes de Kinshasa)
const COMMUNE_COLORS: Record<string, string> = {
  "Bandalungwa": "hsla(0, 65%, 55%, 0.10)",
  "Barumbu": "hsla(15, 65%, 55%, 0.10)",
  "Bumbu": "hsla(30, 65%, 55%, 0.10)",
  "Gombe": "hsla(45, 65%, 55%, 0.10)",
  "Kalamu": "hsla(60, 65%, 55%, 0.10)",
  "Kasa-Vubu": "hsla(75, 65%, 55%, 0.10)",
  "Kimbanseke": "hsla(90, 65%, 55%, 0.10)",
  "Kinshasa": "hsla(105, 65%, 55%, 0.10)",
  "Kintambo": "hsla(120, 65%, 55%, 0.10)",
  "Kisenso": "hsla(135, 65%, 55%, 0.10)",
  "Lemba": "hsla(150, 65%, 55%, 0.10)",
  "Limete": "hsla(165, 65%, 55%, 0.10)",
  "Lingwala": "hsla(180, 65%, 55%, 0.10)",
  "Makala": "hsla(195, 65%, 55%, 0.10)",
  "Maluku": "hsla(210, 65%, 55%, 0.10)",
  "Masina": "hsla(225, 65%, 55%, 0.10)",
  "Matete": "hsla(240, 65%, 55%, 0.10)",
  "Mont-Ngafula": "hsla(255, 65%, 55%, 0.10)",
  "Ndjili": "hsla(270, 65%, 55%, 0.10)",
  "Ngaba": "hsla(285, 65%, 55%, 0.10)",
  "Ngaliema": "hsla(300, 65%, 55%, 0.10)",
  "Ngiri-Ngiri": "hsla(315, 65%, 55%, 0.10)",
  "Nsele": "hsla(330, 65%, 55%, 0.10)",
  "Selembao": "hsla(345, 65%, 55%, 0.10)",
};

function buildCommuneFillColor(highlightCommune?: string): any {
  if (!highlightCommune) return "transparent";
  const entries: any[] = [];
  for (const [name, color] of Object.entries(COMMUNE_COLORS)) {
    const isSelected = name.toLowerCase() === highlightCommune.toLowerCase();
    entries.push(name, isSelected ? color.replace("0.10", "0.25") : "transparent");
  }
  return ["match", ["get", "name"], ...entries, "transparent"];
}

export function MapboxRadar({
  units, sosCalls, structures, signalements = [], incidents = [], activeRescuers = [], layers,
  selectedUnitId, selectedStructureId,
  onSelectUnit, onSelectStructure, onSelectCall,
  onNavigateModule, onPlaceTargeted, flyToTarget, communeFilter, renderSearchBar,
  isTargetActive, proximityTarget, proximityRadius = 5, routeRequest, onRouteResult,
  selectedAlternativeIndex, cleanupKey = 0,
  contextCircles, specializedRadii,
  avenueAnalysis, corridorWidth = 100, cellTowers = [],
  cellHeatmapVisible = false, cellDominanceVisible = false,
  operatorFilters = [], radioFilters = [],
  onViewportChange,
}: MapboxRadarProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const popupRef = useRef<mapboxgl.Popup | null>(null);
  const routeGeometriesRef = useRef<{ main: any; alts: any[] }>({ main: null, alts: [] });
  const [mapReady, setMapReady] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [viewportVersion, setViewportVersion] = useState(0);
  const { isDark } = useTheme();

  // ── Volatile refs ──
  const selectedUnitIdRef = useRef(selectedUnitId);
  const selectedStructureIdRef = useRef(selectedStructureId);
  const onSelectUnitRef = useRef(onSelectUnit);
  const onSelectStructureRef = useRef(onSelectStructure);
  const onSelectCallRef = useRef(onSelectCall);
  const onNavigateModuleRef = useRef(onNavigateModule);
  const unitsRef = useRef(units);
  const sosCallsRef = useRef(sosCalls);
  const structuresRef = useRef(structures);
  const signalementsRef = useRef(signalements);

  selectedUnitIdRef.current = selectedUnitId;
  selectedStructureIdRef.current = selectedStructureId;
  onSelectUnitRef.current = onSelectUnit;
  onSelectStructureRef.current = onSelectStructure;
  onSelectCallRef.current = onSelectCall;
  onNavigateModuleRef.current = onNavigateModule;
  unitsRef.current = units;
  sosCallsRef.current = sosCalls;
  structuresRef.current = structures;
  signalementsRef.current = signalements;

  useEffect(() => {
    (window as any).__radarNavigate = (module: string, id?: string) => {
      onNavigateModule?.(module, id);
    };
    return () => { delete (window as any).__radarNavigate; };
  }, [onNavigateModule]);

  // Ref to track current dark state for style switching
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  // Helper: load all icons + add all sources/layers after style is ready
  const setupMapLayers = useCallback((map: mapboxgl.Map, dark: boolean) => {
    // ── Inject glyphs if missing (custom styles may lack this) ──
    const currentStyle = map.getStyle();
    if (currentStyle && !currentStyle.glyphs) {
      currentStyle.glyphs = "mapbox://fonts/mapbox/{fontstack}/{range}.pbf";
      (map as any).setStyle(currentStyle, { diff: true });
    }

    // Hide logos
    const logos = mapContainer.current?.querySelectorAll(".mapboxgl-ctrl-logo, .mapboxgl-ctrl-attrib");
    logos?.forEach(el => (el as HTMLElement).style.display = "none");

    let iconsLoaded = 0;
    const totalIcons = STRUCTURE_ICON_NAMES.length;

    const onAllIconsLoaded = () => {
        // ── Units cluster source + layers ──
        map.addSource("units-cluster", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
          cluster: true,
          clusterMaxZoom: 14,
          clusterRadius: 50,
        });

        map.addLayer({
          id: "unit-clusters",
          type: "circle",
          source: "units-cluster",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": ["step", ["get", "point_count"], "hsl(214, 84%, 56%)", 5, "hsl(38, 92%, 50%)", 10, "hsl(0, 72%, 51%)"],
            "circle-radius": ["step", ["get", "point_count"], 16, 5, 22, 10, 28],
            "circle-opacity": 0.85,
            "circle-stroke-width": 2,
            "circle-stroke-color": dark ? "hsl(214, 84%, 70%)" : "hsl(0, 0%, 100%)",
          },
        });

        map.addLayer({
          id: "unit-cluster-count",
          type: "symbol",
          source: "units-cluster",
          filter: ["has", "point_count"],
          layout: {
            "text-field": ["get", "point_count_abbreviated"],
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Bold"],
            "text-size": 11,
          },
          paint: { "text-color": "#ffffff" },
        });

        // ── Unclustered units as symbol layer ──
        // Add unit type icons
        for (const unitType of ["police", "pompier", "medical"]) {
          const color = CATEGORY_COLORS[unitType as MarkerCategory] || CATEGORY_COLORS.medical;
          const imgData = createUnitIconImage(unitType, color, 48);
          if (!map.hasImage(`unit-${unitType}`)) {
            map.addImage(`unit-${unitType}`, imgData, { pixelRatio: 2 });
          }
        }

        map.addLayer({
          id: "unclustered-units",
          type: "symbol",
          source: "units-cluster",
          filter: ["!", ["has", "point_count"]],
          layout: {
            "icon-image": [
              "match", ["get", "type"],
              "police", "unit-police",
              "pompier", "unit-pompier",
              "unit-medical"
            ],
            "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.45, 14, 0.65, 17, 0.85],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // ── Structures source + layer (clustered) ──
        map.addSource("structures-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
          cluster: true,
          clusterMaxZoom: 14,
          clusterRadius: 50,
        });

        // Structure clusters circle
        map.addLayer({
          id: "struct-clusters",
          type: "circle",
          source: "structures-src",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": ["step", ["get", "point_count"], dark ? "hsl(142, 71%, 45%)" : "hsl(142, 71%, 35%)", 10, dark ? "hsl(142, 71%, 38%)" : "hsl(142, 71%, 28%)", 30, dark ? "hsl(142, 71%, 32%)" : "hsl(142, 71%, 22%)"],
            "circle-radius": ["step", ["get", "point_count"], 14, 10, 18, 30, 24],
            "circle-opacity": 0.92,
            "circle-stroke-width": 2,
            "circle-stroke-color": dark ? "hsl(142, 71%, 65%)" : "hsl(0, 0%, 100%)",
          },
        });

        // Structure cluster count label
        map.addLayer({
          id: "struct-cluster-count",
          type: "symbol",
          source: "structures-src",
          filter: ["has", "point_count"],
          layout: {
            "text-field": ["get", "point_count_abbreviated"],
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Bold"],
            "text-size": 10,
          },
          paint: { "text-color": "#ffffff" },
        });

        // Individual structure icons (unclustered only)
        map.addLayer({
          id: "structures-layer",
          type: "symbol",
          source: "structures-src",
          filter: ["!", ["has", "point_count"]],
          layout: {
            "icon-image": ["get", "icon"],
            "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.12, 13, 0.18, 15, 0.25, 17, 0.30],
            "icon-allow-overlap": false,
            "icon-ignore-placement": false,
            "icon-padding": 2,
          },
        });

        // ── SOS source + layers ──
        map.addSource("sos-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        // Outer pulsing ring (animated via requestAnimationFrame below)
        map.addLayer({
          id: "sos-pulse",
          type: "circle",
          source: "sos-src",
          paint: {
            "circle-radius": 18,
            "circle-color": "transparent",
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "hsla(0, 72%, 51%, 0.4)",
            "circle-stroke-opacity": 0.7,
          },
        });

        map.addLayer({
          id: "sos-layer",
          type: "circle",
          source: "sos-src",
          paint: {
            "circle-radius": 14,
            "circle-color": "hsl(0, 72%, 51%)",
            "circle-opacity": 0.92,
            "circle-stroke-width": 3,
            "circle-stroke-color": "hsla(0, 72%, 51%, 0.35)",
          },
        });

        // Phone icon via canvas image
        const phoneSize = 48;
        const phoneCanvas = document.createElement("canvas");
        phoneCanvas.width = phoneSize;
        phoneCanvas.height = phoneSize;
        const pCtx = phoneCanvas.getContext("2d")!;
        // Draw black phone icon
        pCtx.fillStyle = "#000000";
        pCtx.font = "bold 26px sans-serif";
        pCtx.textAlign = "center";
        pCtx.textBaseline = "middle";
        pCtx.fillText("📞", phoneSize / 2, phoneSize / 2);
        // Use a cleaner SVG-style phone
        pCtx.clearRect(0, 0, phoneSize, phoneSize);
        pCtx.strokeStyle = "#000000";
        pCtx.fillStyle = "#000000";
        pCtx.lineWidth = 2;
        pCtx.lineCap = "round";
        pCtx.lineJoin = "round";
        const pc = phoneSize / 2;
        const ps = 9;
        // Handset shape
        pCtx.beginPath();
        pCtx.moveTo(pc - ps, pc + ps * 0.4);
        pCtx.quadraticCurveTo(pc - ps, pc - ps * 0.6, pc - ps * 0.5, pc - ps);
        pCtx.lineTo(pc - ps * 0.2, pc - ps * 0.7);
        pCtx.quadraticCurveTo(pc, pc - ps * 0.1, pc, pc);
        pCtx.quadraticCurveTo(pc, pc + ps * 0.1, pc + ps * 0.2, pc + ps * 0.7);
        pCtx.lineTo(pc + ps * 0.5, pc + ps);
        pCtx.quadraticCurveTo(pc + ps, pc + ps * 0.6, pc + ps, pc - ps * 0.4);
        pCtx.stroke();
        pCtx.fill();

        if (!map.hasImage("sos-phone-icon")) {
          map.addImage("sos-phone-icon", pCtx.getImageData(0, 0, phoneSize, phoneSize), { pixelRatio: 2 });
        }

        map.addLayer({
          id: "sos-icon",
          type: "symbol",
          source: "sos-src",
          layout: {
            "icon-image": "sos-phone-icon",
            "icon-size": 0.55,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // ── SOS pulse animation via requestAnimationFrame ──
        let sosPulseFrame: number;
        const animateSosPulse = () => {
          const t = (Date.now() % 2000) / 2000; // 0→1 over 2 seconds
          const radius = 18 + t * 16; // 18→34
          const opacity = 0.7 * (1 - t); // fade out
          if (map.getLayer("sos-pulse")) {
            map.setPaintProperty("sos-pulse", "circle-radius", radius);
            map.setPaintProperty("sos-pulse", "circle-stroke-opacity", opacity);
          }
          sosPulseFrame = requestAnimationFrame(animateSosPulse);
        };
        sosPulseFrame = requestAnimationFrame(animateSosPulse);
        // Store cleanup ref
        (map as any).__sosPulseCleanup = () => cancelAnimationFrame(sosPulseFrame);

        // ── Signalements source + layer ──
        map.addSource("signalements-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        map.addLayer({
          id: "signalements-pulse",
          type: "circle",
          source: "signalements-src",
          filter: ["any", ["==", ["get", "priority"], "critique"], ["==", ["get", "priority"], "haute"]],
          paint: {
            "circle-radius": 18,
            "circle-color": "transparent",
            "circle-stroke-width": 2,
            "circle-stroke-color": "hsla(30, 90%, 50%, 0.3)",
            "circle-stroke-opacity": 0.6,
          },
        });

        map.addLayer({
          id: "signalements-layer",
          type: "circle",
          source: "signalements-src",
          paint: {
            "circle-radius": 8,
            "circle-color": [
              "match", ["get", "category"],
              "urgence_medicale", "#E87C1E",
              "accident", "#DA1E28",
              "incendie", "#FF6B35",
              "agression", "#BE185D",
              "vol", "#7C3AED",
              "infrastructure", "#0EA5E9",
              "environnement", "#10B981",
              "#6B7280"
            ],
            "circle-opacity": 0.9,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "rgba(255,255,255,0.5)",
          },
        });

        map.addLayer({
          id: "signalements-icon",
          type: "symbol",
          source: "signalements-src",
          layout: {
            "text-field": "!",
            "text-size": 11,
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
            "text-allow-overlap": true,
            "text-ignore-placement": true,
          },
          paint: {
            "text-color": "#ffffff",
          },
        });

        // ── Rescuers (secouristes terrain) source + layers ──
        map.addSource("rescuers-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        // Rescuer pulse ring — only for en_intervention status
        map.addLayer({
          id: "rescuers-pulse",
          type: "circle",
          source: "rescuers-src",
          filter: ["==", ["get", "status"], "en_intervention"],
          paint: {
            "circle-radius": 18,
            "circle-color": "transparent",
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "hsla(30, 95%, 55%, 0.5)",
            "circle-stroke-opacity": 0.7,
          },
        });

        map.addLayer({
          id: "rescuers-layer",
          type: "circle",
          source: "rescuers-src",
          paint: {
            "circle-radius": 8,
            "circle-color": [
              "match", ["get", "status"],
              "active", "hsl(142, 71%, 45%)",
              "en_intervention", "hsl(30, 95%, 55%)",
              "en_route", "hsl(214, 84%, 56%)",
              "on_scene", "hsl(30, 95%, 55%)",
              "hsl(0, 0%, 45%)", // offline/default
            ],
            "circle-opacity": [
              "match", ["get", "status"],
              "offline", 0.4,
              0.95,
            ],
            "circle-stroke-width": 2.5,
            "circle-stroke-color": dark ? "hsl(214, 84%, 70%)" : "hsl(0, 0%, 100%)",
          },
        });

        map.addLayer({
          id: "rescuers-icon",
          type: "symbol",
          source: "rescuers-src",
          layout: {
            "text-field": "⛑",
            "text-size": 11,
            "text-allow-overlap": true,
            "text-ignore-placement": true,
            "text-offset": [0, 0],
          },
        });

        // Rescuer label (status text below icon)
        map.addLayer({
          id: "rescuers-label",
          type: "symbol",
          source: "rescuers-src",
          layout: {
            "text-field": ["get", "status_label"],
            "text-size": 9,
            "text-offset": [0, 1.8],
            "text-allow-overlap": false,
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
          },
          paint: {
            "text-color": dark ? "hsl(0, 0%, 80%)" : "hsl(0, 0%, 30%)",
            "text-halo-color": dark ? "hsl(0, 0%, 6%)" : "hsl(0, 0%, 100%)",
            "text-halo-width": 1,
          },
        });

        // ── Heatmap source + layer ──
        map.addSource("incidents-heatmap", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        map.addLayer({
          id: "incidents-heatmap-layer",
          type: "heatmap",
          source: "incidents-heatmap",
          paint: {
            "heatmap-weight": ["interpolate", ["linear"], ["get", "weight"], 0, 0.3, 1, 1],
            "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 15, 2.5],
            "heatmap-color": [
              "interpolate", ["linear"], ["heatmap-density"],
              0, "rgba(0,0,0,0)",
              0.1, "hsla(210,70%,50%,0.25)",
              0.3, "hsla(180,70%,50%,0.4)",
              0.5, "hsla(60,90%,55%,0.55)",
              0.7, "hsla(30,95%,55%,0.7)",
              0.9, "hsla(0,85%,55%,0.85)",
              1, "hsla(0,90%,40%,1)",
            ],
            "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 8, 20, 12, 35, 15, 50],
            "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.85, 16, 0.5],
          },
          layout: { visibility: "none" },
        });

        // ── Sectors (communes) source + layers ──
        map.addSource("sectors-boundaries", {
          type: "geojson",
          data: kinshasaSectors as any,
        });

        map.addLayer({
          id: "sectors-fill",
          type: "fill",
          source: "sectors-boundaries",
          paint: {
            "fill-color": buildCommuneFillColor(),
            "fill-outline-color": dark ? "hsla(214, 84%, 65%, 0.6)" : "hsla(214, 84%, 46%, 0.5)",
          },
          layout: { visibility: "none" },
        });

        map.addLayer({
          id: "sectors-line",
          type: "line",
          source: "sectors-boundaries",
          paint: {
            "line-color": dark ? "hsla(214, 84%, 65%, 0.85)" : "hsla(214, 84%, 40%, 0.7)",
            "line-width": dark ? 2 : 1.5,
            "line-dasharray": [4, 2],
          },
          layout: { visibility: "none" },
        });

        map.addLayer({
          id: "sectors-labels",
          type: "symbol",
          source: "sectors-boundaries",
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Bold"],
            "text-size": 10,
            "text-transform": "uppercase",
            "text-letter-spacing": 0.08,
            visibility: "none",
          },
          paint: {
            "text-color": dark ? "hsla(214, 84%, 75%, 0.85)" : "hsla(214, 84%, 35%, 0.8)",
            "text-halo-color": dark ? "hsla(0, 0%, 6%, 0.8)" : "hsla(0, 0%, 100%, 0.8)",
            "text-halo-width": 1.5,
          },
        });

        // ── Health Zones (zones de santé) source + layers ──
        map.addSource("health-zones-boundaries", {
          type: "geojson",
          data: healthZonesData as any,
        });

        map.addLayer({
          id: "health-zones-fill",
          type: "fill",
          source: "health-zones-boundaries",
          paint: {
            "fill-color": dark ? "hsla(142, 71%, 45%, 0.08)" : "hsla(142, 71%, 45%, 0.06)",
            "fill-outline-color": dark ? "hsla(142, 71%, 55%, 0.4)" : "hsla(142, 71%, 35%, 0.3)",
          },
          layout: { visibility: "none" },
        });

        map.addLayer({
          id: "health-zones-line",
          type: "line",
          source: "health-zones-boundaries",
          paint: {
            "line-color": dark ? "hsla(142, 71%, 55%, 0.7)" : "hsla(142, 71%, 35%, 0.6)",
            "line-width": 0.7,
            "line-dasharray": [4, 3],
          },
          layout: { visibility: "none" },
        });

        map.addLayer({
          id: "health-zones-labels",
          type: "symbol",
          source: "health-zones-boundaries",
          layout: {
            "text-field": ["get", "zone_sante"],
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Bold"],
            "text-size": 9,
            "text-transform": "uppercase",
            "text-letter-spacing": 0.05,
            "text-allow-overlap": false,
            visibility: "none",
          },
          paint: {
            "text-color": dark ? "hsla(142, 71%, 70%, 0.85)" : "hsla(142, 71%, 30%, 0.8)",
            "text-halo-color": dark ? "hsla(0, 0%, 6%, 0.8)" : "hsla(0, 0%, 100%, 0.8)",
            "text-halo-width": 1.5,
          },
        });

        // Health zones hover popup
        const hzPopup = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "220px", className: "radar-popup" });
        map.on("mousemove", "health-zones-fill", (e) => {
          if (!e.features?.[0]) return;
          const p = e.features[0].properties!;
          hzPopup.setLngLat(e.lngLat).setHTML(`
            <div style="font-family:'IBM Plex Sans',sans-serif;padding:8px 10px;background:${dark ? 'rgba(15,15,15,0.85)' : 'rgba(255,255,255,0.92)'};backdrop-filter:blur(12px);border-radius:8px;border-left:3px solid hsl(142,71%,45%);min-width:180px;">
              <div style="display:flex;align-items:center;gap:5px;margin-bottom:5px;">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="hsl(142,71%,55%)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><line x1="2" x2="6" y1="12" y2="12"/></svg>
                <span style="font-weight:700;font-size:11px;color:hsl(142,71%,${dark ? '60' : '35'}%);letter-spacing:0.3px;">${p.zone_sante}</span>
              </div>
              <div style="font-size:9px;color:${dark ? '#9CA3AF' : '#6B7280'};margin-bottom:6px;font-weight:500;">${p.commune}</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                <div style="background:${dark ? 'rgba(34,197,94,0.1)' : 'rgba(34,197,94,0.08)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;color:${dark ? '#e5e7eb' : '#1f2937'};">${Number(p.population).toLocaleString("fr-FR")}</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;letter-spacing:0.5px;">Population</div>
                </div>
                <div style="background:${dark ? 'rgba(59,130,246,0.1)' : 'rgba(59,130,246,0.08)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;color:${dark ? '#e5e7eb' : '#1f2937'};">${p.nb_aires_sante}</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;letter-spacing:0.5px;">Aires Santé</div>
                </div>
                <div style="background:${dark ? 'rgba(168,85,247,0.1)' : 'rgba(168,85,247,0.08)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;color:${dark ? '#e5e7eb' : '#1f2937'};">${p.nb_ess}</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;letter-spacing:0.5px;">ESS</div>
                </div>
                <div style="background:${dark ? 'rgba(251,191,36,0.1)' : 'rgba(251,191,36,0.08)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;color:${dark ? '#e5e7eb' : '#1f2937'};">${p.nb_villages_avenues}</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;letter-spacing:0.5px;">Avenues</div>
                </div>
              </div>
            </div>
          `).addTo(map);
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "health-zones-fill", () => {
          hzPopup.remove();
          map.getCanvas().style.cursor = "";
        });

        // Health zones click — toggle selection with opacity animation
        let selectedHealthZone: string | null = null;
        map.on("click", "health-zones-fill", (e) => {
          if (!e.features?.[0]) return;
          const zoneName = e.features[0].properties?.zone_sante;
          if (!zoneName) return;
          const isDeselect = selectedHealthZone === zoneName;
          selectedHealthZone = isDeselect ? null : zoneName;

          if (selectedHealthZone) {
            map.setPaintProperty("health-zones-fill", "fill-opacity", [
              "case", ["==", ["get", "zone_sante"], selectedHealthZone], 0.3, 0.04
            ]);
            map.setPaintProperty("health-zones-line", "line-width", [
              "case", ["==", ["get", "zone_sante"], selectedHealthZone], 1.8, 0.4
            ]);
            map.setPaintProperty("health-zones-line", "line-color", [
              "case", ["==", ["get", "zone_sante"], selectedHealthZone],
              dark ? "hsla(142, 71%, 65%, 0.9)" : "hsla(142, 71%, 35%, 0.9)",
              dark ? "hsla(142, 71%, 45%, 0.25)" : "hsla(142, 71%, 35%, 0.25)"
            ]);
          } else {
            map.setPaintProperty("health-zones-fill", "fill-opacity", 0.06);
            map.setPaintProperty("health-zones-line", "line-width", 0.7);
            map.setPaintProperty("health-zones-line", "line-color", dark ? "hsla(142, 71%, 45%, 0.35)" : "hsla(142, 71%, 35%, 0.35)");
          }
        });

        // ── Click handlers for native layers ──

        // Units click
        map.on("click", "unclustered-units", (e) => {
          if (!e.features?.length) return;
          const props = e.features[0].properties!;
          const unitId = props.id;
          const isSel = unitId === selectedUnitIdRef.current;
          onSelectUnitRef.current(isSel ? null : unitId);
          onSelectStructureRef.current(null);

          const unit = unitsRef.current.find(u => u.id === unitId);
          // No popup — Intel Panel only (via onSelectUnit)
        });

        // Cluster click
        map.on("click", "unit-clusters", (e) => {
          const features = map.queryRenderedFeatures(e.point, { layers: ["unit-clusters"] });
          if (!features.length) return;
          const clusterId = features[0].properties?.cluster_id;
          const source = map.getSource("units-cluster") as mapboxgl.GeoJSONSource;
          source.getClusterExpansionZoom(clusterId, (err, zoom) => {
            if (err || zoom == null) return;
            const geometry = features[0].geometry;
            if (geometry.type === "Point") {
              map.easeTo({ center: geometry.coordinates as [number, number], zoom });
            }
          });
        });

        // Structure clusters click — zoom in
        map.on("click", "struct-clusters", (e) => {
          const features = map.queryRenderedFeatures(e.point, { layers: ["struct-clusters"] });
          if (!features.length) return;
          const clusterId = features[0].properties?.cluster_id;
          const source = map.getSource("structures-src") as mapboxgl.GeoJSONSource;
          source.getClusterExpansionZoom(clusterId, (err, zoom) => {
            if (err || zoom == null) return;
            const geometry = features[0].geometry;
            if (geometry.type === "Point") {
              map.easeTo({ center: geometry.coordinates as [number, number], zoom });
            }
          });
        });

        // Structures click — Intel Panel only, no popup
        map.on("click", "structures-layer", (e) => {
          if (!e.features?.length) return;
          const props = e.features[0].properties!;
          const structId = props.id;
          const isSel = structId === selectedStructureIdRef.current;
          onSelectStructureRef.current(isSel ? null : structId);
          onSelectUnitRef.current(null);
        });

        // SOS click
        map.on("click", "sos-layer", (e) => {
          if (!e.features?.length) return;
          const props = e.features[0].properties!;
          const call = sosCallsRef.current.find(c => c.id === props.id);
          if (call) {
            onSelectCallRef.current(call);
            popupRef.current?.remove();
            popupRef.current = new mapboxgl.Popup({ offset: 20, closeButton: true, closeOnClick: true, className: "radar-popup", maxWidth: "280px" })
              .setLngLat(e.lngLat)
              .setHTML(sosPopupHTML(call))
              .addTo(map);
          }
        });

        // Signalements click
        map.on("click", "signalements-layer", (e) => {
          if (!e.features?.length) return;
          const props = e.features[0].properties!;
          const sig = signalementsRef.current.find(s => s.id === props.id);
          if (sig) {
            onNavigateModuleRef.current?.("signalements", sig.id);
            popupRef.current?.remove();
            popupRef.current = new mapboxgl.Popup({ offset: 14, closeButton: true, closeOnClick: true, className: "radar-popup", maxWidth: "280px" })
              .setLngLat(e.lngLat)
              .setHTML(signalementPopupHTML(sig))
              .addTo(map);
          }
        });

        // Cursor handlers for all clickable layers
        const clickableLayers = ["unclustered-units", "unit-clusters", "struct-clusters", "structures-layer", "sos-layer", "signalements-layer", "signalements-icon"];
        clickableLayers.forEach(layerId => {
          map.on("mouseenter", layerId, () => { map.getCanvas().style.cursor = "pointer"; });
          map.on("mouseleave", layerId, () => { map.getCanvas().style.cursor = ""; });
        });

        // ── Cell Towers source + layers (with clustering) ──
        map.addSource("cell-towers-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
          cluster: true,
          clusterMaxZoom: 13,
          clusterRadius: 40,
        });

        // Cluster circles
        map.addLayer({
          id: "cell-tower-clusters",
          type: "circle",
          source: "cell-towers-src",
          filter: ["has", "point_count"],
          paint: {
            "circle-radius": ["step", ["get", "point_count"], 12, 10, 16, 50, 22],
            "circle-color": "#6B7280",
            "circle-opacity": 0.7,
            "circle-stroke-width": 1.5,
            "circle-stroke-color": dark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.1)",
          },
          layout: { visibility: "none" },
        });

        // Cluster count labels
        map.addLayer({
          id: "cell-tower-cluster-count",
          type: "symbol",
          source: "cell-towers-src",
          filter: ["has", "point_count"],
          layout: {
            "text-field": "{point_count_abbreviated}",
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Regular"],
            "text-size": 10,
            visibility: "none",
          },
          paint: { "text-color": "#ffffff" },
        });

        // Range halo (unclustered only)
        map.addLayer({
          id: "cell-tower-range",
          type: "circle",
          source: "cell-towers-src",
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              10, ["*", ["get", "range"], 0.003],
              14, ["*", ["get", "range"], 0.03],
              18, ["*", ["get", "range"], 0.15],
            ],
            "circle-color": ["get", "color"],
            "circle-opacity": 0.08,
            "circle-stroke-width": 0,
          },
          layout: { visibility: "none" },
        });

        // Points (unclustered)
        map.addLayer({
          id: "cell-tower-points",
          type: "circle",
          source: "cell-towers-src",
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 14, 4, 18, 7],
            "circle-color": ["get", "color"],
            "circle-opacity": 0.85,
            "circle-stroke-width": 1,
            "circle-stroke-color": dark ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.7)",
          },
          layout: { visibility: "none" },
        });

        // Labels at high zoom
        map.addLayer({
          id: "cell-tower-labels",
          type: "symbol",
          source: "cell-towers-src",
          minzoom: 14,
          filter: ["!", ["has", "point_count"]],
          layout: {
            "text-field": ["concat", ["get", "radio"], " · ", ["get", "operator"]],
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
            "text-size": 8,
            "text-offset": [0, 1.2],
            "text-allow-overlap": false,
            visibility: "none",
          },
          paint: {
            "text-color": dark ? "rgba(255,255,255,0.6)" : "rgba(0,0,0,0.55)",
            "text-halo-color": dark ? "rgba(0,0,0,0.7)" : "rgba(255,255,255,0.8)",
            "text-halo-width": 1,
          },
        });

        // Zoom into cluster on click
        map.on("click", "cell-tower-clusters", (e) => {
          const features = map.queryRenderedFeatures(e.point, { layers: ["cell-tower-clusters"] });
          if (!features[0]) return;
          const clusterId = features[0].properties!.cluster_id;
          (map.getSource("cell-towers-src") as mapboxgl.GeoJSONSource).getClusterExpansionZoom(clusterId, (err, zoom) => {
            if (err || zoom == null) return;
            map.easeTo({ center: (features[0].geometry as any).coordinates, zoom: zoom + 1 });
          });
        });
        map.on("mouseenter", "cell-tower-clusters", () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", "cell-tower-clusters", () => { map.getCanvas().style.cursor = ""; });

        // Cell tower popup — operational language
        const ctPopup = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "260px", className: "radar-popup" });
        map.on("mouseenter", "cell-tower-points", (e) => {
          if (!e.features?.[0]) return;
          map.getCanvas().style.cursor = "pointer";
          const p = e.features[0].properties!;
          const sig = getSignalQuality(p.signal || 0);
          const rel = getReliability(p.samples || 0);
          const sigBars = sig.level === "fort" ? "▓▓▓▓" : sig.level === "moyen" ? "▓▓▓░" : sig.level === "faible" ? "▓▓░░" : "▓░░░";
          ctPopup.setLngLat(e.lngLat).setHTML(`
            <div style="font-family:'IBM Plex Sans',sans-serif;padding:8px 10px;background:${dark ? 'rgba(15,15,15,0.9)' : 'rgba(255,255,255,0.95)'};backdrop-filter:blur(12px);border-radius:8px;border-left:3px solid ${p.color};min-width:200px;">
              <div style="display:flex;align-items:center;gap:5px;margin-bottom:4px;">
                <span style="font-size:12px;">📡</span>
                <span style="font-weight:700;font-size:11px;color:${p.color};">${p.operator}</span>
                <span style="font-size:9px;color:${dark ? '#9CA3AF' : '#6B7280'};margin-left:auto;">${p.radio}</span>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-top:4px;">
                <div style="background:${dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:10px;font-weight:600;color:${sig.color};letter-spacing:1px;">${sigBars}</div>
                  <div style="font-size:10px;font-weight:600;color:${sig.color};">Signal ${sig.label}</div>
                </div>
                <div style="background:${dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:10px;font-weight:600;color:${dark ? '#e5e7eb' : '#1f2937'};">${p.range}m</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;">Couverture</div>
                </div>
                <div style="background:${dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:10px;font-weight:600;color:${dark ? '#e5e7eb' : '#1f2937'};">±${p.range}m</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;">Précision loc.</div>
                </div>
                <div style="background:${dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'};border-radius:4px;padding:3px 5px;text-align:center;">
                  <div style="font-size:10px;font-weight:600;color:${dark ? '#e5e7eb' : '#1f2937'};">${rel.label}</div>
                  <div style="font-size:7px;color:${dark ? '#9CA3AF' : '#6B7280'};text-transform:uppercase;">Fiabilité</div>
                </div>
              </div>
              <div style="font-size:8px;color:${dark ? '#6B7280' : '#9CA3AF'};margin-top:4px;">Cell ID: ${p.mcc}-${p.mnc}-${p.lac}-${p.cellid}</div>
            </div>
          `).addTo(map);
        });
        map.on("mouseleave", "cell-tower-points", () => {
          ctPopup.remove();
          map.getCanvas().style.cursor = "";
        });

        // ── Cell Coverage Heatmap source + layer ──
        map.addSource("cell-heatmap-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "cell-coverage-heatmap",
          type: "heatmap",
          source: "cell-heatmap-src",
          layout: { visibility: "none" },
          paint: {
            "heatmap-weight": ["get", "weight"],
            "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 14, 1.2, 18, 2],
            "heatmap-radius": [
              "interpolate", ["linear"], ["zoom"],
              10, ["*", ["get", "range"], 0.008],
              14, ["*", ["get", "range"], 0.06],
              18, ["*", ["get", "range"], 0.2],
            ],
            "heatmap-color": [
              "interpolate", ["linear"], ["heatmap-density"],
              0, "rgba(0,0,0,0)",
              0.15, "hsla(0, 72%, 50%, 0.3)",
              0.35, "hsla(25, 90%, 50%, 0.4)",
              0.55, "hsla(45, 90%, 55%, 0.5)",
              0.8, "hsla(120, 60%, 50%, 0.5)",
              1, "hsla(142, 71%, 45%, 0.6)",
            ],
            "heatmap-opacity": 0.65,
          },
        });

        // ── Operator Dominance fill layer ──
        map.addSource("cell-dominance-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "cell-dominance-fill",
          type: "fill",
          source: "cell-dominance-src",
          layout: { visibility: "none" },
          paint: {
            "fill-color": ["get", "color"],
            "fill-opacity": 0.12,
          },
        });

        // ── Custom antenna icon ──
        const antennaSize = 48;
        const antennaCanvas = document.createElement("canvas");
        antennaCanvas.width = antennaSize;
        antennaCanvas.height = antennaSize;
        const actx = antennaCanvas.getContext("2d")!;
        // Draw antenna/pylon icon
        actx.strokeStyle = "#ffffff";
        actx.lineWidth = 2;
        actx.lineCap = "round";
        const cx = antennaSize / 2;
        // Mast
        actx.beginPath();
        actx.moveTo(cx, 6);
        actx.lineTo(cx, 38);
        actx.stroke();
        // Base triangle
        actx.beginPath();
        actx.moveTo(cx - 10, 38);
        actx.lineTo(cx + 10, 38);
        actx.lineTo(cx, 28);
        actx.closePath();
        actx.stroke();
        // Signal arcs
        actx.lineWidth = 1.5;
        [8, 14].forEach(r => {
          actx.beginPath();
          actx.arc(cx, 10, r, -Math.PI * 0.7, -Math.PI * 0.3);
          actx.stroke();
          actx.beginPath();
          actx.arc(cx, 10, r, -Math.PI * 0.7 + Math.PI, -Math.PI * 0.3 + Math.PI);
          actx.stroke();
        });
        const antennaImageData = actx.getImageData(0, 0, antennaSize, antennaSize);
        map.addImage("antenna-icon", antennaImageData, { pixelRatio: 2 });

        // ── Antenna symbol layer (high zoom) ──
        map.addLayer({
          id: "cell-tower-symbols",
          type: "symbol",
          source: "cell-towers-src",
          minzoom: 14,
          filter: ["!", ["has", "point_count"]],
          layout: {
            "icon-image": "antenna-icon",
            "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.5, 18, 0.9],
            "icon-allow-overlap": true,
            visibility: "none",
          },
          paint: {
            "icon-opacity": 0.9,
          },
        });

        setMapReady(true);
      };

      // Load all structure icons
      STRUCTURE_ICON_NAMES.forEach(type => {
        const url = STRUCTURE_ICON_MAP[type];
        map.loadImage(url, (err, image) => {
          if (!err && image) {
            if (!map.hasImage(`struct-${type}`)) {
              map.addImage(`struct-${type}`, image, { pixelRatio: 4 });
            }
          }
          iconsLoaded++;
          if (iconsLoaded === totalIcons) {
            onAllIconsLoaded();
          }
        });
      });
  }, []);

  // Init map — only once, no isDark dependency
  useEffect(() => {
    if (!mapContainer.current) return;

    mapboxgl.accessToken = MAPBOX_TOKEN;
    const map = new mapboxgl.Map({
      container: mapContainer.current,
      style: isDarkRef.current ? DARK_STYLE : LIGHT_STYLE,
      center: KINSHASA_CENTER,
      zoom: 12,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      logoPosition: "bottom-left",
    });

    // Fallback if custom style fails — only during initial load, not during animations
    const styleLoadedRef = { value: false };
    map.on("style.load", () => { styleLoadedRef.value = true; });
    map.on("error", (e) => {
      if (e?.error?.message?.includes("style") && !styleLoadedRef.value) {
        console.warn("Mapbox style error during init, falling back to default dark style");
        map.setStyle(isDarkRef.current ? "mapbox://styles/mapbox/dark-v11" : LIGHT_STYLE);
      }
    });

    map.on("load", () => {
      setupMapLayers(map, isDarkRef.current);
      // Emit initial viewport
      const b = map.getBounds();
      onViewportChange?.({
        latmin: b.getSouth(),
        latmax: b.getNorth(),
        lonmin: b.getWest(),
        lonmax: b.getEast(),
      }, map.getZoom());
    });

    // Emit viewport on every moveend for progressive cell tower loading
    map.on("moveend", () => {
      const b = map.getBounds();
      onViewportChange?.({
        latmin: parseFloat(b.getSouth().toFixed(3)),
        latmax: parseFloat(b.getNorth().toFixed(3)),
        lonmin: parseFloat(b.getWest().toFixed(3)),
        lonmax: parseFloat(b.getEast().toFixed(3)),
      }, map.getZoom());
      setViewportVersion(v => v + 1);
    });

    map.addControl(new mapboxgl.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
    map.addControl(new mapboxgl.ScaleControl({ maxWidth: 100 }), "bottom-left");

    mapRef.current = map;

    return () => {
      (map as any).__sosPulseCleanup?.();
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [setupMapLayers]);

  // Theme switch — use setStyle() instead of recreating the map
  const initialMountRef = useRef(true);
  useEffect(() => {
    if (initialMountRef.current) {
      initialMountRef.current = false;
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    const currentStyleUrl = isDark ? DARK_STYLE : LIGHT_STYLE;

    setMapReady(false);
    const onStyleLoad = () => {
      setupMapLayers(map, isDark);
    };

    map.once("style.load", onStyleLoad);
    map.setStyle(currentStyleUrl);

    return () => {
      map.off("style.load", onStyleLoad);
    };
  }, [isDark, setupMapLayers]);

  // Fly-to with cinematic God's Eye animation + place geometry support
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;

    const isAvenue = flyToTarget.placeGeometry?.type === "avenue";
    const isBuilding = flyToTarget.placeGeometry?.type === "building";
    const dark = isDarkRef.current;

    // Phase 1: slight zoom out
    map.easeTo({ pitch: 0, bearing: 0, duration: 400 });

    setTimeout(() => {
      // Phase 2: cinematic approach — deeper zoom for avenues
      map.flyTo({
        center: [flyToTarget.lng, flyToTarget.lat],
        zoom: isAvenue ? 17 : isBuilding ? 18 : (flyToTarget.zoom || 16),
        pitch: isBuilding ? 60 : isAvenue ? 55 : 45,
        bearing: isAvenue && flyToTarget.placeGeometry?.bearing ? flyToTarget.placeGeometry.bearing : -20,
        speed: 0.6,
        curve: 1.8,
        essential: true,
        duration: 3000,
      });
    }, 450);

    // Add God's Eye reticle + place-specific visuals after arrival
    setTimeout(() => {
      // === Avenue line ===
      if (isAvenue && flyToTarget.placeGeometry?.coordinates) {
        const coords = flyToTarget.placeGeometry.coordinates;

        // Colors: bright neon gold in dark mode, vivid blue in light mode
        const glowColor = dark ? "rgba(255, 215, 0, 0.9)" : "hsla(214, 84%, 56%, 0.5)";
        const coreColor = dark ? "#FFD700" : "hsla(214, 84%, 56%, 1)";
        const fillColor = dark ? "#FFD700" : "hsla(214, 84%, 70%, 1)";

        // Add/update GeoJSON source for avenue line
        const srcId = "avenue-line-src";
        const existingSrc = map.getSource(srcId) as mapboxgl.GeoJSONSource | undefined;
        const lineData: GeoJSON.FeatureCollection = {
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: coords },
          }],
        };

        if (existingSrc) {
          existingSrc.setData(lineData);
          try {
            map.setPaintProperty("avenue-line-glow", "line-color", glowColor);
            map.setPaintProperty("avenue-line-glow", "line-width", dark ? 18 : 28);
            map.setPaintProperty("avenue-line-glow", "line-blur", dark ? 8 : 20);
            map.setPaintProperty("avenue-line-core", "line-color", coreColor);
            map.setPaintProperty("avenue-line-core", "line-width", dark ? 9 : 7);
            map.setPaintProperty("avenue-line-core", "line-opacity", 1);
          } catch { /* layers may not exist yet */ }
          // Remove old fill layer if exists and recreate for gradient
          try { map.removeLayer("avenue-line-fill"); } catch { /* */ }
        } else {
          map.addSource(srcId, { type: "geojson", data: lineData, lineMetrics: true });
          // Glow layer
          map.addLayer({
            id: "avenue-line-glow",
            type: "line",
            source: srcId,
            paint: {
              "line-color": glowColor,
              "line-width": dark ? 18 : 28,
              "line-blur": dark ? 8 : 20,
            },
          });
          // Core line — starts invisible, will fade in with liquid effect
          map.addLayer({
            id: "avenue-line-core",
            type: "line",
            source: srcId,
            paint: {
              "line-color": coreColor,
              "line-width": dark ? 9 : 7,
              "line-opacity": 0,
            },
          });
        }

        // ── Cinematic liquid fill animation ──
        const totalPoints = coords.length;
        const liquidDuration = 3000;
        const liquidStart = performance.now();
        let liquidFrameId: number;

        // Progressive fill source
        const fillSrcId = "avenue-line-fill-src";
        const headSrcId = "avenue-line-fill-head-src";
        try { map.removeLayer("avenue-line-fill"); } catch { /* */ }
        try { map.removeLayer("avenue-line-fill-trail"); } catch { /* */ }
        try { map.removeLayer("avenue-line-fill-head"); } catch { /* */ }
        try { map.removeSource(fillSrcId); } catch { /* */ }
        try { map.removeSource(headSrcId); } catch { /* */ }

        // Main fill line
        map.addSource(fillSrcId, {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [coords[0]] } },
        });
        // Trail layer (lower opacity, wider — depth effect)
        map.addLayer({
          id: "avenue-line-fill-trail",
          type: "line",
          source: fillSrcId,
          paint: {
            "line-color": dark ? "rgba(250,199,72,0.3)" : "hsla(214, 84%, 56%, 0.25)",
            "line-width": 16,
            "line-blur": 6,
            "line-opacity": 1,
          },
        });
        // Core fill line
        map.addLayer({
          id: "avenue-line-fill",
          type: "line",
          source: fillSrcId,
          paint: {
            "line-color": dark ? "#FAC748" : "hsla(214, 84%, 56%, 1)",
            "line-width": 10,
            "line-opacity": 0.9,
          },
        });

        // Leading glow head (circle at the wavefront)
        map.addSource(headSrcId, {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: coords[0] } },
        });
        map.addLayer({
          id: "avenue-line-fill-head",
          type: "circle",
          source: headSrcId,
          paint: {
            "circle-radius": 10,
            "circle-color": dark ? "#FAC748" : "hsl(214, 84%, 56%)",
            "circle-blur": 0.8,
            "circle-opacity": 0.9,
          },
        });

        // Interpolate between two coordinate points
        const lerpCoord = (a: number[], b: number[], t: number): [number, number] => [
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
        ];

        // Calculate cumulative distances for uniform speed
        const distances: number[] = [0];
        for (let i = 1; i < totalPoints; i++) {
          const dx = coords[i][0] - coords[i - 1][0];
          const dy = coords[i][1] - coords[i - 1][1];
          distances.push(distances[i - 1] + Math.sqrt(dx * dx + dy * dy));
        }
        const totalDist = distances[totalPoints - 1];

        const animateLiquid = (now: number) => {
          const elapsed = now - liquidStart;
          let p = Math.min(elapsed / liquidDuration, 1);
          // Smooth ease-in-out
          p = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

          const targetDist = p * totalDist;

          // Find which segment we're on
          let segIdx = 0;
          for (let i = 1; i < totalPoints; i++) {
            if (distances[i] >= targetDist) { segIdx = i - 1; break; }
            if (i === totalPoints - 1) segIdx = i - 1;
          }

          // Build partial coordinates up to current progress
          const partialCoords: [number, number][] = [];
          for (let i = 0; i <= segIdx; i++) {
            partialCoords.push(coords[i] as [number, number]);
          }
          // Interpolate within the current segment
          const segLen = distances[segIdx + 1] - distances[segIdx];
          let headCoord: [number, number] = coords[segIdx] as [number, number];
          if (segLen > 0) {
            const segProgress = (targetDist - distances[segIdx]) / segLen;
            headCoord = lerpCoord(coords[segIdx], coords[segIdx + 1], segProgress);
            partialCoords.push(headCoord);
          }

          // Update fill line source
          const fillSrc = map.getSource(fillSrcId) as mapboxgl.GeoJSONSource | undefined;
          if (fillSrc && partialCoords.length >= 2) {
            fillSrc.setData({
              type: "Feature",
              properties: {},
              geometry: { type: "LineString", coordinates: partialCoords },
            });
          }

          // Move leading glow head
          const headSrc = map.getSource(headSrcId) as mapboxgl.GeoJSONSource | undefined;
          if (headSrc) {
            headSrc.setData({
              type: "Feature",
              properties: {},
              geometry: { type: "Point", coordinates: headCoord },
            });
          }

          // Pulse the head glow size during fill
          try {
            const headPulse = 10 + 4 * Math.sin(elapsed * 0.008);
            map.setPaintProperty("avenue-line-fill-head", "circle-radius", headPulse);
          } catch { /* */ }

          // Fade in core line progressively
          try {
            map.setPaintProperty("avenue-line-core", "line-opacity", Math.min(p * 1.5, 1));
          } catch { /* */ }

          if (p < 1) {
            liquidFrameId = requestAnimationFrame(animateLiquid);
          } else {
            // ── Completion flash ──
            try {
              map.setPaintProperty("avenue-line-fill", "line-width", 14);
              map.setPaintProperty("avenue-line-fill-head", "circle-radius", 18);
              map.setPaintProperty("avenue-line-fill-head", "circle-opacity", 1);
            } catch { /* */ }
            setTimeout(() => {
              try {
                map.setPaintProperty("avenue-line-fill", "line-width", 10);
                map.setPaintProperty("avenue-line-fill-head", "circle-opacity", 0);
              } catch { /* */ }
            }, 250);

            // ── Post-fill pulsation via RAF (replaces setInterval) ──
            let pulseFrameId: number;
            const pulseStart = performance.now();
            const animatePulse = (ts: number) => {
              const t = (ts - pulseStart) * 0.001; // seconds
              try {
                const coreOsc = 0.7 + 0.3 * Math.sin(t * 2.5);
                const glowOsc = 0.5 + 0.5 * Math.sin(t * 1.8);
                map.setPaintProperty("avenue-line-core", "line-opacity", coreOsc);
                map.setPaintProperty("avenue-line-glow", "line-opacity", glowOsc);
              } catch { /* */ }
              pulseFrameId = requestAnimationFrame(animatePulse);
            };
            pulseFrameId = requestAnimationFrame(animatePulse);
            (map as any).__avenueMarchInterval = pulseFrameId;
          }
        };
        liquidFrameId = requestAnimationFrame(animateLiquid);
        (map as any).__avenueFillInterval = liquidFrameId;

        // Emit proximity target callback
        if (onPlaceTargeted) {
          const avName = flyToTarget.placeGeometry?.placeName || "Avenue";
          onPlaceTargeted(flyToTarget.lat, flyToTarget.lng, avName);
        }

        // Show layers
        try {
          map.setLayoutProperty("avenue-line-glow", "visibility", "visible");
          map.setLayoutProperty("avenue-line-core", "visibility", "visible");
          map.setLayoutProperty("avenue-line-fill", "visibility", "visible");
        } catch { /* */ }

        // Avenue label marker
        const labelEl = document.createElement("div");
        labelEl.className = "avenue-label-marker";
        const avName = flyToTarget.placeGeometry.placeName || "";
        labelEl.innerHTML = `<div class="avenue-label-content" style="${dark ? 'color:#FAC748;border-color:rgba(250,199,72,0.4);text-shadow:0 0 12px rgba(250,199,72,0.6);' : ''}">AVE. ${avName.toUpperCase()}</div>`;
        const labelMarker = new mapboxgl.Marker({ element: labelEl, anchor: "center" })
          .setLngLat([flyToTarget.lng, flyToTarget.lat])
          .addTo(map);

        // ── Cinematic travelling along avenue (multi-point) ──
        if (coords.length >= 2) {
          const waypointCount = Math.min(4, coords.length);
          const indices: number[] = [];
          for (let i = 0; i < waypointCount; i++) {
            indices.push(Math.floor(i * (coords.length - 1) / (waypointCount - 1)));
          }

          let delay = 1500;
          for (let i = 1; i < indices.length; i++) {
            const idx = indices[i];
            const prevIdx = indices[i - 1];
            const segBearing = Math.atan2(
              (coords[idx][0] as number) - (coords[prevIdx][0] as number),
              (coords[idx][1] as number) - (coords[prevIdx][1] as number)
            ) * (180 / Math.PI);
            
            ((d: number, c: [number, number], b: number) => {
              setTimeout(() => {
                map.easeTo({
                  center: c,
                  bearing: b,
                  zoom: 17,
                  pitch: 55,
                  duration: 1800,
                  easing: (t: number) => t * (2 - t),
                });
              }, d);
            })(delay, coords[idx] as [number, number], segBearing);
            delay += 2000;
          }

          // Phase 3: zoom out to see full avenue
          setTimeout(() => {
            const allLngs = coords.map(c => c[0] as number);
            const allLats = coords.map(c => c[1] as number);
            const centerLng = (Math.min(...allLngs) + Math.max(...allLngs)) / 2;
            const centerLat = (Math.min(...allLats) + Math.max(...allLats)) / 2;
            map.easeTo({
              center: [centerLng, centerLat],
              zoom: 15.5,
              pitch: 30,
              bearing: 0,
              duration: 2000,
              easing: (t: number) => t * (2 - t),
            });
          }, delay + 500);
        }

        // Store label marker ref for centralized cleanup
        (map as any).__avenueLabelMarker = labelMarker;

        return; // Don't show standard reticle for avenues
      }

      // === Building highlight + geometric footprint + orbital rotation ===
      if (isBuilding) {
        // Emit proximity target for building
        if (onPlaceTargeted) {
          onPlaceTargeted(flyToTarget.lat, flyToTarget.lng, flyToTarget.placeGeometry?.placeName || "Bâtiment");
        }

        // Phase 1: God's Eye reticle targeting (1.5s)
        const buildingEl = document.createElement("div");
        buildingEl.className = "building-highlight-marker";
        const buildingMarker = new mapboxgl.Marker({ element: buildingEl, anchor: "center" })
          .setLngLat([flyToTarget.lng, flyToTarget.lat])
          .addTo(map);

        // Phase 2: Detect building footprint
        const targetPoint = map.project([flyToTarget.lng, flyToTarget.lat]);

        // Try polygon from Nominatim first
        let footprintPolygon: [number, number][] | null = null;
        if (flyToTarget.placeGeometry?.polygon && flyToTarget.placeGeometry.polygon.length > 0) {
          footprintPolygon = flyToTarget.placeGeometry.polygon[0] as [number, number][];
        }

        // Fallback: query Mapbox building layer (supports both 2D and 3D/fill-extrusion)
        if (!footprintPolygon) {
          try {
            const allLayers = map.getStyle().layers || [];
            const buildingLayerIds = allLayers
              .filter(l =>
                l.id.includes("building") ||
                (l as any)["source-layer"]?.includes("building") ||
                l.type === "fill-extrusion"
              )
              .map(l => l.id);

            let buildingFeatures: mapboxgl.MapboxGeoJSONFeature[] = [];
            const searchRadius = 50;
            const bbox: [mapboxgl.PointLike, mapboxgl.PointLike] = [
              [targetPoint.x - searchRadius, targetPoint.y - searchRadius],
              [targetPoint.x + searchRadius, targetPoint.y + searchRadius],
            ];

            if (buildingLayerIds.length > 0) {
              buildingFeatures = map.queryRenderedFeatures(bbox, { layers: buildingLayerIds });
            }

            // If no results with layer filter, try without filter and manually match
            if (buildingFeatures.length === 0) {
              const allFeatures = map.queryRenderedFeatures(bbox);
              buildingFeatures = allFeatures.filter(f =>
                f.sourceLayer?.includes("building") ||
                f.layer?.id?.includes("building") ||
                f.layer?.type === "fill-extrusion"
              );
            }

            if (buildingFeatures.length > 0) {
              const geom = buildingFeatures[0].geometry;
              if (geom.type === "Polygon" && geom.coordinates?.length > 0) {
                footprintPolygon = geom.coordinates[0] as [number, number][];
              } else if (geom.type === "MultiPolygon" && geom.coordinates?.length > 0) {
                footprintPolygon = geom.coordinates[0][0] as [number, number][];
              }
            }
          } catch { /* building layer may not exist */ }
        }

        // Fallback: generate estimated rectangle
        if (!footprintPolygon) {
          const offset = 0.0003; // ~30m
          const lng = flyToTarget.lng;
          const lat = flyToTarget.lat;
          footprintPolygon = [
            [lng - offset, lat - offset * 0.7],
            [lng + offset, lat - offset * 0.7],
            [lng + offset, lat + offset * 0.7],
            [lng - offset, lat + offset * 0.7],
            [lng - offset, lat - offset * 0.7],
          ];
        }

        // ── Adaptive zoom: fitBounds for large polygons ──
        const polyBounds = new mapboxgl.LngLatBounds();
        footprintPolygon.forEach(c => polyBounds.extend(c as [number, number]));
        const lngSpan = polyBounds.getEast() - polyBounds.getWest();
        const latSpan = polyBounds.getNorth() - polyBounds.getSouth();
        if (lngSpan > 0.005 || latSpan > 0.005) {
          // Large zone — use fitBounds instead of fixed flyTo
          map.fitBounds(polyBounds, {
            padding: { top: 120, bottom: 300, left: 100, right: 380 },
            duration: 2000,
            pitch: 45,
          });
        }

        const outlineColor = dark ? "#FAC748" : "hsla(214, 84%, 56%, 1)";
        const fillColorBldg = dark ? "rgba(250, 199, 72, 0.15)" : "hsla(214, 84%, 56%, 0.1)";

        // Add building outline source + layers
        const bldgSrcId = "building-outline-src";
        const bldgTraceSrcId = "building-outline-trace-src";
        try { map.removeLayer("building-outline-border"); } catch { /* */ }
        try { map.removeLayer("building-outline-glow"); } catch { /* */ }
        try { map.removeSource(bldgSrcId); } catch { /* */ }
        try { map.removeLayer("building-outline-trace"); } catch { /* */ }
        try { map.removeSource(bldgTraceSrcId); } catch { /* */ }

        // Full polygon for fill (added but hidden initially)
        const bldgData: GeoJSON.FeatureCollection = {
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            properties: {},
            geometry: { type: "Polygon", coordinates: [footprintPolygon] },
          }],
        };
        map.addSource(bldgSrcId, { type: "geojson", data: bldgData });
        map.addLayer({
          id: "building-outline-glow",
          type: "fill",
          source: bldgSrcId,
          paint: { "fill-color": fillColorBldg, "fill-opacity": 0 },
        });

        // Progressive trace line source — starts with first point only
        map.addSource(bldgTraceSrcId, {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [footprintPolygon[0]] } },
        });
        map.addLayer({
          id: "building-outline-trace",
          type: "line",
          source: bldgTraceSrcId,
          paint: { "line-color": outlineColor, "line-width": 3, "line-opacity": 1 },
        });

        // Calculate cumulative perimeter distances for uniform speed
        const perimDists: number[] = [0];
        for (let i = 1; i < footprintPolygon.length; i++) {
          const dx = footprintPolygon[i][0] - footprintPolygon[i - 1][0];
          const dy = footprintPolygon[i][1] - footprintPolygon[i - 1][1];
          perimDists.push(perimDists[i - 1] + Math.sqrt(dx * dx + dy * dy));
        }
        const totalPerim = perimDists[perimDists.length - 1];

        // Animate: progressively extend the trace LineString along the polygon edges
        const drawDuration = 2000;
        const drawStart = performance.now();
        let drawFrameId: number;

        const animateOutlineDraw = (now: number) => {
          const elapsed = now - drawStart;
          let progress = Math.min(elapsed / drawDuration, 1);
          progress = 1 - Math.pow(1 - progress, 3); // ease-out cubic

          const targetDist = progress * totalPerim;

          // Build partial coordinates along the polygon perimeter
          const partial: [number, number][] = [footprintPolygon[0]];
          for (let i = 1; i < footprintPolygon.length; i++) {
            if (perimDists[i] <= targetDist) {
              partial.push(footprintPolygon[i]);
            } else {
              // Interpolate within this segment
              const segLen = perimDists[i] - perimDists[i - 1];
              if (segLen > 0) {
                const t = (targetDist - perimDists[i - 1]) / segLen;
                partial.push([
                  footprintPolygon[i - 1][0] + (footprintPolygon[i][0] - footprintPolygon[i - 1][0]) * t,
                  footprintPolygon[i - 1][1] + (footprintPolygon[i][1] - footprintPolygon[i - 1][1]) * t,
                ]);
              }
              break;
            }
          }

          // Update trace source
          const traceSrc = map.getSource(bldgTraceSrcId) as mapboxgl.GeoJSONSource | undefined;
          if (traceSrc && partial.length >= 2) {
            traceSrc.setData({
              type: "Feature",
              properties: {},
              geometry: { type: "LineString", coordinates: partial },
            });
          }

          // Fade in fill progressively
          try {
            map.setPaintProperty("building-outline-glow", "fill-opacity", progress * (dark ? 0.2 : 0.12));
          } catch { /* */ }

          if (progress < 1) {
            drawFrameId = requestAnimationFrame(animateOutlineDraw);
          } else {
            // Drawing complete — add static full border
            try {
              map.addLayer({
                id: "building-outline-border",
                type: "line",
                source: bldgSrcId,
                paint: { "line-color": outlineColor, "line-width": 3, "line-opacity": 1 },
              });
            } catch { /* */ }

            // ═══ Phase 4: SCAN — Progressive fill following building shape ═══
            // Calculate bounding box of footprint
            let minLat = Infinity, maxLat = -Infinity;
            for (const coord of footprintPolygon) {
              if (coord[1] < minLat) minLat = coord[1];
              if (coord[1] > maxLat) maxLat = coord[1];
            }
            const latRange = maxLat - minLat;

            // Helper: clip the building polygon at a given latitude threshold
            // Returns a polygon that is the portion of the footprint below `clipLat`
            const clipPolygonAtLat = (poly: [number, number][], clipLat: number): [number, number][] => {
              const clipped: [number, number][] = [];
              for (let i = 0; i < poly.length; i++) {
                const curr = poly[i];
                const next = poly[(i + 1) % poly.length];
                const currBelow = curr[1] <= clipLat;
                const nextBelow = next[1] <= clipLat;

                if (currBelow) clipped.push(curr);

                // Edge crosses the clip line
                if (currBelow !== nextBelow) {
                  const t = (clipLat - curr[1]) / (next[1] - curr[1]);
                  const interpLng = curr[0] + t * (next[0] - curr[0]);
                  clipped.push([interpLng, clipLat]);
                }
              }
              if (clipped.length > 0 && (clipped[0][0] !== clipped[clipped.length - 1][0] || clipped[0][1] !== clipped[clipped.length - 1][1])) {
                clipped.push(clipped[0]);
              }
              return clipped;
            };

            // Helper: get horizontal intersections of the polygon at a given latitude (for scan line)
            const getHorizontalLineAtLat = (poly: [number, number][], lat: number): [number, number][] => {
              const xs: number[] = [];
              for (let i = 0; i < poly.length - 1; i++) {
                const a = poly[i], b = poly[i + 1];
                if ((a[1] <= lat && b[1] >= lat) || (b[1] <= lat && a[1] >= lat)) {
                  if (Math.abs(b[1] - a[1]) > 1e-10) {
                    const t = (lat - a[1]) / (b[1] - a[1]);
                    if (t >= 0 && t <= 1) xs.push(a[0] + t * (b[0] - a[0]));
                  }
                }
              }
              xs.sort((a, b) => a - b);
              return xs.length >= 2 ? [[xs[0], lat], [xs[xs.length - 1], lat]] : [];
            };

            // Scan fill source + layers
            const scanFillSrcId = "building-scan-fill-src";
            const scanLineSrcId = "building-scan-line-src";
            try { map.removeLayer("building-scan-fill"); } catch { /* */ }
            try { map.removeLayer("building-scan-line"); } catch { /* */ }
            try { map.removeLayer("building-scan-fill-glow"); } catch { /* */ }
            try { map.removeSource(scanFillSrcId); } catch { /* */ }
            try { map.removeSource(scanLineSrcId); } catch { /* */ }

            const emptyPoly: GeoJSON.Feature = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[]] } };
            const emptyLine: GeoJSON.Feature = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } };

            map.addSource(scanFillSrcId, { type: "geojson", data: emptyPoly });
            map.addLayer({
              id: "building-scan-fill",
              type: "fill",
              source: scanFillSrcId,
              paint: { "fill-color": dark ? "#FAC748" : "hsl(214, 84%, 56%)", "fill-opacity": 0.35 },
            });
            map.addLayer({
              id: "building-scan-fill-glow",
              type: "fill",
              source: scanFillSrcId,
              paint: { "fill-color": dark ? "#FAC748" : "hsl(214, 84%, 56%)", "fill-opacity": 0.12 },
            });

            map.addSource(scanLineSrcId, { type: "geojson", data: emptyLine });
            map.addLayer({
              id: "building-scan-line",
              type: "line",
              source: scanLineSrcId,
              paint: { "line-color": dark ? "#FAC748" : "hsl(214, 84%, 56%)", "line-width": 3, "line-opacity": 0.9 },
            });

            // Cinematic zoom during scan
            const currentZoom = map.getZoom();
            map.easeTo({ zoom: Math.min(currentZoom + 1, 19), pitch: 55, duration: 2000 });

            // Animate: 2 passes (up then down) over ~4s
            const scanDuration = 4000;
            const scanStart = performance.now();
            let scanFrameId: number;

            // Close the polygon ring for clipping
            const closedPoly = footprintPolygon[0][0] === footprintPolygon[footprintPolygon.length - 1][0]
              && footprintPolygon[0][1] === footprintPolygon[footprintPolygon.length - 1][1]
              ? footprintPolygon
              : [...footprintPolygon, footprintPolygon[0]];

            const animateScan = (now: number) => {
              const elapsed = now - scanStart;
              const totalP = Math.min(elapsed / scanDuration, 1);

              // 2 passes: up (0→0.5), down (0.5→1)
              const passIndex = totalP < 0.5 ? 0 : 1;
              const passProgress = passIndex === 0 ? totalP * 2 : (totalP - 0.5) * 2;
              const eased = passProgress < 0.5
                ? 2 * passProgress * passProgress
                : 1 - Math.pow(-2 * passProgress + 2, 2) / 2;

              // Pass 0: fill from bottom to top, Pass 1: drain from top to bottom
              const clipLat = passIndex === 0
                ? minLat + eased * latRange
                : minLat + (1 - eased) * latRange;

              const clipped = clipPolygonAtLat(closedPoly, clipLat);
              const scanLine = getHorizontalLineAtLat(closedPoly, clipLat);

              const fillSrc = map.getSource(scanFillSrcId) as mapboxgl.GeoJSONSource | undefined;
              const lineSrc = map.getSource(scanLineSrcId) as mapboxgl.GeoJSONSource | undefined;

              if (fillSrc && clipped.length >= 3) {
                fillSrc.setData({
                  type: "Feature", properties: {},
                  geometry: { type: "Polygon", coordinates: [clipped] },
                });
              }
              if (lineSrc && scanLine.length >= 2) {
                lineSrc.setData({
                  type: "Feature", properties: {},
                  geometry: { type: "LineString", coordinates: scanLine },
                });
              }

              if (totalP < 1) {
                scanFrameId = requestAnimationFrame(animateScan);
              } else {
                // Scan complete — fade out scan layers, start pulsation
                let fadeStep = 0;
                const fadeInterval = setInterval(() => {
                  fadeStep++;
                  const fadeOp = Math.max(0, 0.35 - fadeStep * 0.035);
                  try {
                    map.setPaintProperty("building-scan-fill", "fill-opacity", fadeOp);
                    map.setPaintProperty("building-scan-fill-glow", "fill-opacity", fadeOp * 0.3);
                    map.setPaintProperty("building-scan-line", "line-opacity", fadeOp * 2);
                  } catch { /* */ }
                  if (fadeOp <= 0) {
                    clearInterval(fadeInterval);
                    try { map.removeLayer("building-scan-fill"); } catch { /* */ }
                    try { map.removeLayer("building-scan-fill-glow"); } catch { /* */ }
                    try { map.removeLayer("building-scan-line"); } catch { /* */ }
                    try { map.removeSource(scanFillSrcId); } catch { /* */ }
                    try { map.removeSource(scanLineSrcId); } catch { /* */ }
                  }
                }, 50);

                // Ease back after scan
                map.easeTo({ pitch: 45, duration: 1500 });

                // Start pulsation
                let pulseStep = 0;
                const pulseInterval = setInterval(() => {
                  pulseStep++;
                  try {
                    const fillOsc = dark
                      ? 0.1 + 0.15 * Math.sin(pulseStep * 0.08)
                      : 0.06 + 0.08 * Math.sin(pulseStep * 0.08);
                    map.setPaintProperty("building-outline-glow", "fill-opacity", fillOsc);
                    const borderOsc = 0.6 + 0.4 * Math.sin(pulseStep * 0.1);
                    map.setPaintProperty("building-outline-border", "line-opacity", borderOsc);
                  } catch { /* */ }
                }, 50);
                (map as any).__buildingPulseInterval = pulseInterval;
              }
            };

            scanFrameId = requestAnimationFrame(animateScan);
            (map as any).__scanFrameId = scanFrameId;
          }
        };

        // Start outline drawing after 1.5s (after God's Eye reticle converges)
        setTimeout(() => {
          drawFrameId = requestAnimationFrame(animateOutlineDraw);
        }, 1500);

        // Orbital rotation around the building
        const startBearing = map.getBearing();
        const rotationDuration = 4000;
        const startTime = performance.now();
        let animFrameId: number;
        const animateOrbit = (now: number) => {
          const elapsed = now - startTime;
          const progress = Math.min(elapsed / rotationDuration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          map.setBearing(startBearing + eased * 90);
          if (progress < 1) {
            animFrameId = requestAnimationFrame(animateOrbit);
          }
        };
        setTimeout(() => {
          animFrameId = requestAnimationFrame(animateOrbit);
        }, 500);

        // Store building marker ref for centralized cleanup
        (map as any).__buildingHighlightMarker = buildingMarker;

        return;
      }

      // Standard God's Eye reticle
      const el = document.createElement("div");
      el.className = "gods-eye-marker";
      el.innerHTML = `
        <div class="gods-eye-container">
          <div class="gods-eye-ring gods-eye-ring-1"></div>
          <div class="gods-eye-ring gods-eye-ring-2"></div>
          <div class="gods-eye-ring gods-eye-ring-3"></div>
          <div class="gods-eye-crosshair">
            <div class="gods-eye-line gods-eye-h"></div>
            <div class="gods-eye-line gods-eye-v"></div>
          </div>
          <div class="gods-eye-core"></div>
          <div class="gods-eye-label">
            <span class="gods-eye-title">POSITION LOCALISÉE</span>
            <span class="gods-eye-coords">${(flyToTarget.lat ?? 0).toFixed(4)}°, ${(flyToTarget.lng ?? 0).toFixed(4)}°</span>
          </div>
        </div>
      `;
      const marker = new mapboxgl.Marker({ element: el, anchor: "center" })
        .setLngLat([flyToTarget.lng, flyToTarget.lat])
        .addTo(map);

      // Store marker ref for centralized cleanup
      (map as any).__godsEyeMarker = marker;
    }, 3500);
  }, [flyToTarget]);

  // ── Data sync effect — updates GeoJSON sources only ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // ── Units GeoJSON — only include units with valid GPS ──
    const activeUnits = layers.units ? units.filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0) : [];
    const unitsGeoJSON: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: activeUnits.map(unit => ({
        type: "Feature" as const,
        properties: { id: unit.id, callsign: unit.callsign, type: unit.type, status: unit.status, agentName: unit.agentName },
        geometry: { type: "Point" as const, coordinates: [unit.lng, unit.lat] },
      })),
    };
    const unitsSrc = map.getSource("units-cluster") as mapboxgl.GeoJSONSource | undefined;
    if (unitsSrc) unitsSrc.setData(unitsGeoJSON);

    // ── Structures GeoJSON ──
    const structFeatures: GeoJSON.Feature[] = layers.structures
      ? structures.filter(s => s.isOpen).map(s => ({
          type: "Feature" as const,
          properties: { id: s.id, name: s.name, type: s.type, icon: `struct-${s.type}` },
          geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
        }))
      : [];
    const structSrc = map.getSource("structures-src") as mapboxgl.GeoJSONSource | undefined;
    if (structSrc) structSrc.setData({ type: "FeatureCollection", features: structFeatures });

    // ── SOS GeoJSON — filter by commune if active ──
    let filteredSOS = sosCalls.filter(c => c.status === "pending" || c.status === "triaged");
    if (communeFilter) {
      filteredSOS = filteredSOS.filter(call => {
        const incident = incidents.find(i => i.location_lat === call.lat && i.location_lng === call.lng);
        return incident?.commune?.toLowerCase() === communeFilter.toLowerCase();
      });
    }
    const sosFeatures: GeoJSON.Feature[] = layers.sos
      ? filteredSOS.map(call => ({
          type: "Feature" as const,
          properties: { id: call.id, citizenName: call.citizenName, phone: call.phone, callType: call.type },
          geometry: { type: "Point" as const, coordinates: [call.lng, call.lat] },
        }))
      : [];
    const sosSrc = map.getSource("sos-src") as mapboxgl.GeoJSONSource | undefined;
    if (sosSrc) sosSrc.setData({ type: "FeatureCollection", features: sosFeatures });

    // ── Signalements GeoJSON ──
    const sigFeatures: GeoJSON.Feature[] = (layers.signalements !== false)
      ? signalements.filter(s => s.lat && s.lng && s.status !== "résolu" && s.status !== "archivé").map(sig => ({
          type: "Feature" as const,
          properties: { id: sig.id, title: sig.title, category: sig.category, priority: sig.priority, status: sig.status, reference: sig.reference, citizen_name: sig.citizen_name, commune: sig.commune },
          geometry: { type: "Point" as const, coordinates: [sig.lng!, sig.lat!] },
        }))
      : [];
    const sigSrc = map.getSource("signalements-src") as mapboxgl.GeoJSONSource | undefined;
    if (sigSrc) sigSrc.setData({ type: "FeatureCollection", features: sigFeatures });

    // ── Rescuers GeoJSON ──
    const rescuerStatusLabels: Record<string, string> = {
      active: "Actif", en_intervention: "En intervention", en_route: "En route",
      on_scene: "Sur zone", offline: "Hors ligne",
    };
    const rescuerFeatures: GeoJSON.Feature[] = (layers.rescuers !== false)
      ? activeRescuers.map(r => ({
          type: "Feature" as const,
          properties: {
            id: r.id, user_id: r.user_id, status: r.status || "active",
            battery: r.battery, speed: r.speed,
            status_label: rescuerStatusLabels[r.status || "active"] || r.status || "Actif",
          },
          geometry: { type: "Point" as const, coordinates: [r.lng, r.lat] },
        }))
      : [];
    const rescuersSrc = map.getSource("rescuers-src") as mapboxgl.GeoJSONSource | undefined;
    if (rescuersSrc) rescuersSrc.setData({ type: "FeatureCollection", features: rescuerFeatures });

    // ── Layer visibility toggles ──
    try {
      map.setLayoutProperty("unclustered-units", "visibility", layers.units ? "visible" : "none");
      map.setLayoutProperty("unit-clusters", "visibility", layers.units ? "visible" : "none");
      map.setLayoutProperty("unit-cluster-count", "visibility", layers.units ? "visible" : "none");
    } catch { /* not ready */ }
    try {
      map.setLayoutProperty("structures-layer", "visibility", layers.structures ? "visible" : "none");
    } catch { /* not ready */ }
    try {
      map.setLayoutProperty("sos-layer", "visibility", layers.sos ? "visible" : "none");
      map.setLayoutProperty("sos-pulse", "visibility", layers.sos ? "visible" : "none");
      map.setLayoutProperty("sos-icon", "visibility", layers.sos ? "visible" : "none");
    } catch { /* not ready */ }
    try {
      const sigVis = layers.signalements !== false ? "visible" : "none";
      map.setLayoutProperty("signalements-layer", "visibility", sigVis);
      map.setLayoutProperty("signalements-icon", "visibility", sigVis);
      map.setLayoutProperty("signalements-pulse", "visibility", sigVis);
    } catch { /* not ready */ }
    try {
      const rescVis = layers.rescuers !== false ? "visible" : "none";
      map.setLayoutProperty("rescuers-layer", "visibility", rescVis);
      map.setLayoutProperty("rescuers-pulse", "visibility", rescVis);
      map.setLayoutProperty("rescuers-icon", "visibility", rescVis);
      map.setLayoutProperty("rescuers-label", "visibility", rescVis);
    } catch { /* not ready */ }
  }, [units, sosCalls, structures, signalements, activeRescuers, layers, mapReady, communeFilter, incidents]);

  // Heatmap data + visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    try {
      map.setLayoutProperty("incidents-heatmap-layer", "visibility", layers.heatmap ? "visible" : "none");
    } catch { /* layer not ready */ }

    if (!layers.heatmap) return;

    const PRIORITY_WEIGHT: Record<string, number> = { critical: 1, high: 0.75, medium: 0.5, low: 0.25 };
    const features: GeoJSON.Feature[] = incidents
      .filter(i => i.location_lat && i.location_lng)
      .map(i => ({
        type: "Feature" as const,
        properties: { weight: PRIORITY_WEIGHT[i.priority] ?? 0.5 },
        geometry: { type: "Point" as const, coordinates: [i.location_lng!, i.location_lat!] },
      }));

    const source = map.getSource("incidents-heatmap") as mapboxgl.GeoJSONSource | undefined;
    if (source) source.setData({ type: "FeatureCollection", features });
  }, [incidents, layers.heatmap, mapReady]);

  // Sectors visibility + commune highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const vis = layers.sectors ? "visible" : "none";
      map.setLayoutProperty("sectors-fill", "visibility", vis);
      map.setLayoutProperty("sectors-line", "visibility", vis);
      map.setLayoutProperty("sectors-labels", "visibility", vis);
      // Update fill colors with commune highlight
      if (layers.sectors) {
        map.setPaintProperty("sectors-fill", "fill-color", buildCommuneFillColor(communeFilter));
      }
    } catch { /* not ready */ }
  }, [layers.sectors, mapReady, communeFilter]);

  // Health zones visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const vis = layers.healthZones ? "visible" : "none";
      map.setLayoutProperty("health-zones-fill", "visibility", vis);
      map.setLayoutProperty("health-zones-line", "visibility", vis);
      map.setLayoutProperty("health-zones-labels", "visibility", vis);
    } catch { /* not ready */ }
  }, [layers.healthZones, mapReady]);

  // Cell towers data + visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    try {
      const vis = layers.cellTowers ? "visible" : "none";
      ["cell-tower-range", "cell-tower-points", "cell-tower-labels", "cell-tower-clusters", "cell-tower-cluster-count", "cell-tower-symbols"].forEach(id => {
        try { map.setLayoutProperty(id, "visibility", vis); } catch { /* layer may not exist yet */ }
      });
    } catch { /* not ready */ }

    if (!layers.cellTowers || !cellTowers.length) return;

    const features: GeoJSON.Feature[] = cellTowers.map(t => {
      const op = getOperatorInfo(t.mnc);
      return {
        type: "Feature" as const,
        properties: {
          mcc: t.mcc, mnc: t.mnc, lac: t.lac, cellid: t.cellid,
          radio: t.radio, range: t.range, samples: t.samples,
          signal: t.averageSignalStrength || 0,
          operator: op.name, color: op.color,
        },
        geometry: { type: "Point" as const, coordinates: [t.lng, t.lat] },
      };
    });

    const src = map.getSource("cell-towers-src") as mapboxgl.GeoJSONSource | undefined;
    if (src) src.setData({ type: "FeatureCollection", features });
  }, [cellTowers, layers.cellTowers, mapReady]);

  // Cell coverage heatmap data + visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      map.setLayoutProperty("cell-coverage-heatmap", "visibility", cellHeatmapVisible ? "visible" : "none");
    } catch { /* */ }
    if (!cellHeatmapVisible || !cellTowers.length) return;
    const heatFeatures = buildHeatmapFeatures(cellTowers);
    const src = map.getSource("cell-heatmap-src") as mapboxgl.GeoJSONSource | undefined;
    if (src) src.setData({ type: "FeatureCollection", features: heatFeatures });
  }, [cellTowers, cellHeatmapVisible, mapReady]);

  // Cell dominance layer data + visibility (viewport-scoped, zoom-guarded)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      map.setLayoutProperty("cell-dominance-fill", "visibility", cellDominanceVisible ? "visible" : "none");
    } catch { /* */ }
    if (!cellDominanceVisible || cellTowers.length < 2) return;

    // Only compute dominance at zoom >= 12 to prevent heavy main-thread work
    const currentZoom = map.getZoom();
    if (currentZoom < 12) return;

    // Use current viewport bounds instead of all towers' extent
    const bounds = map.getBounds();
    const bbox = {
      latmin: bounds.getSouth(),
      latmax: bounds.getNorth(),
      lonmin: bounds.getWest(),
      lonmax: bounds.getEast(),
    };

    // Coarser resolution at lower zooms, finer at higher zooms
    const latSpan = bbox.latmax - bbox.latmin;
    const lngSpan = bbox.lonmax - bbox.lonmin;
    const area = latSpan * lngSpan;
    // Cap grid cells at 1500 max to prevent UI freeze
    const maxCells = currentZoom >= 15 ? 1500 : 800;
    const resolution = Math.max(0.003, Math.sqrt(area / maxCells));
    const cellSize = resolution;

    // Filter towers within or near viewport for faster computation
    const pad = resolution * 5;
    const viewTowers = cellTowers.filter(t =>
      t.lat >= bbox.latmin - pad && t.lat <= bbox.latmax + pad &&
      t.lng >= bbox.lonmin - pad && t.lng <= bbox.lonmax + pad
    );
    if (viewTowers.length < 2) return;

    // Use requestIdleCallback or setTimeout to avoid blocking the main thread
    const computeAndSet = () => {
      const grid = computeDominanceGrid(viewTowers, bbox, resolution);
      const features: GeoJSON.Feature[] = grid.map(c => ({
        type: "Feature" as const,
        properties: { color: c.color, operator: c.operator },
        geometry: {
          type: "Polygon" as const,
          coordinates: [[
            [c.lng - cellSize / 2, c.lat - cellSize / 2],
            [c.lng + cellSize / 2, c.lat - cellSize / 2],
            [c.lng + cellSize / 2, c.lat + cellSize / 2],
            [c.lng - cellSize / 2, c.lat + cellSize / 2],
            [c.lng - cellSize / 2, c.lat - cellSize / 2],
          ]],
        },
      }));
      const src = map.getSource("cell-dominance-src") as mapboxgl.GeoJSONSource | undefined;
      if (src) src.setData({ type: "FeatureCollection", features });
    };

    // Schedule off main thread paint cycle
    if ('requestIdleCallback' in window) {
      (window as any).requestIdleCallback(computeAndSet, { timeout: 2000 });
    } else {
      setTimeout(computeAndSet, 100);
    }
  }, [cellTowers, cellDominanceVisible, mapReady, viewportVersion]);

  // Operator + radio filters (GPU-native Mapbox filters)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const towerLayers = ["cell-tower-points", "cell-tower-range", "cell-tower-labels", "cell-tower-symbols"];
    const baseFilter: any[] = ["!", ["has", "point_count"]];
    const filters: any[] = ["all", baseFilter];
    if (operatorFilters.length > 0) {
      filters.push(["in", ["get", "operator"], ["literal", operatorFilters]]);
    }
    if (radioFilters.length > 0) {
      filters.push(["in", ["get", "radio"], ["literal", radioFilters]]);
    }
    towerLayers.forEach(id => {
      try { map.setFilter(id, filters.length > 2 ? filters : baseFilter); } catch { /* */ }
    });
  }, [operatorFilters, radioFilters, mapReady]);


  const simpleFlyTo = useCallback((lng: number, lat: number, zoom?: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [lng, lat], zoom: zoom || 16, duration: 2000, essential: true });
  }, []);

  // ═══ Granular cleanup functions ═══
  const cleanupIntelVisuals = useCallback((map: mapboxgl.Map) => {
    try { cancelAnimationFrame((map as any).__avenueFillInterval); } catch { /* */ }
    try { cancelAnimationFrame((map as any).__avenueMarchInterval); } catch { /* */ }
    try { (map as any).__avenueLabelMarker?.remove(); } catch { /* */ }
    ["avenue-line-glow", "avenue-line-core", "avenue-line-fill", "avenue-line-fill-trail", "avenue-line-fill-head"].forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    try { map.removeSource("avenue-line-fill-src"); } catch { /* */ }
    try { map.removeSource("avenue-line-fill-head-src"); } catch { /* */ }
    try { map.removeSource("avenue-line-src"); } catch { /* */ }
    try { clearInterval((map as any).__buildingPulseInterval); } catch { /* */ }
    try { cancelAnimationFrame((map as any).__scanFrameId); } catch { /* */ }
    try { (map as any).__buildingHighlightMarker?.remove(); } catch { /* */ }
    ["building-outline-border", "building-outline-trace", "building-outline-glow",
      "building-scan-fill", "building-scan-fill-glow", "building-scan-line"].forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    ["building-outline-src", "building-outline-trace-src", "building-scan-fill-src", "building-scan-line-src"]
      .forEach(s => { try { map.removeSource(s); } catch { /* */ } });
    try { (map as any).__godsEyeMarker?.remove(); } catch { /* */ }
  }, []);

  const cleanupProximityVisuals = useCallback((map: mapboxgl.Map) => {
    ["proximity-radius-fill", "proximity-radius-line", "proximity-unit-markers", "proximity-unit-labels", "proximity-structure-markers"]
      .forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    ["proximity-radius-src", "proximity-markers-src"].forEach(s => { try { map.removeSource(s); } catch { /* */ } });
  }, []);

  const cleanupRouteVisuals = useCallback((map: mapboxgl.Map) => {
    ["route-main", "route-main-casing", "route-alt-0", "route-alt-1", "route-ant-trail"]
      .forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    ["route-main-src", "route-alt-0-src", "route-alt-1-src"].forEach(s => { try { map.removeSource(s); } catch { /* */ } });
    try { cancelAnimationFrame((map as any).__routeAntFrame); } catch { /* */ }
    document.querySelector(".route-info-panel")?.remove();
  }, []);

  const cleanupContextVisuals = useCallback((map: mapboxgl.Map) => {
    // Context circles
    for (let i = 0; i < 3; i++) {
      try { map.removeLayer(`context-circle-fill-${i}`); } catch { /* */ }
      try { map.removeLayer(`context-circle-line-${i}`); } catch { /* */ }
      try { map.removeSource(`context-circle-src-${i}`); } catch { /* */ }
    }
    // Specialized radii
    ["medical", "police", "pompier"].forEach(type => {
      try { map.removeLayer(`specialized-radius-fill-${type}`); } catch { /* */ }
      try { map.removeLayer(`specialized-radius-line-${type}`); } catch { /* */ }
      try { map.removeSource(`specialized-radius-src-${type}`); } catch { /* */ }
    });
    try { cancelAnimationFrame((map as any).__contextPulseFrame); } catch { /* */ }
  }, []);

  const cleanupCorridorVisuals = useCallback((map: mapboxgl.Map) => {
    ["corridor-fill", "corridor-line", "corridor-segments"].forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    ["corridor-src", "corridor-segments-src"].forEach(s => { try { map.removeSource(s); } catch { /* */ } });
    // Access point markers
    try { ((map as any).__corridorAccessMarkers || []).forEach((m: any) => m.remove()); } catch { /* */ }
    (map as any).__corridorAccessMarkers = [];
    // Intersection markers  
    try { ((map as any).__corridorIntersectionMarkers || []).forEach((m: any) => m.remove()); } catch { /* */ }
    (map as any).__corridorIntersectionMarkers = [];
    try { cancelAnimationFrame((map as any).__corridorPulseFrame); } catch { /* */ }
    // Cancel corridor fade-in RAF
    try { cancelAnimationFrame((map as any).__corridorFadeFrame); } catch { /* */ }
    // Cancel segment fade RAF
    try { cancelAnimationFrame((map as any).__segmentFadeFrame); } catch { /* */ }
    // Cancel stagger timeouts for markers
    try { ((map as any).__corridorMarkerTimeouts || []).forEach((t: number) => clearTimeout(t)); } catch { /* */ }
    (map as any).__corridorMarkerTimeouts = [];
    // Cancel march interval
    try { clearInterval((map as any).__avenueMarchInterval); } catch { /* */ }
  }, []);

  const cleanupAllVisuals = useCallback((map: mapboxgl.Map) => {
    cleanupIntelVisuals(map);
    cleanupProximityVisuals(map);
    cleanupRouteVisuals(map);
    cleanupContextVisuals(map);
    cleanupCorridorVisuals(map);
    map.easeTo({ pitch: 0, bearing: 0, duration: 1500 });
  }, [cleanupIntelVisuals, cleanupProximityVisuals, cleanupRouteVisuals, cleanupContextVisuals, cleanupCorridorVisuals]);

  // ═══ A — Persistance des tracés : cleanup quand isTargetActive passe à false ═══
  const prevTargetActiveRef = useRef(isTargetActive);
  useEffect(() => {
    const wasActive = prevTargetActiveRef.current;
    prevTargetActiveRef.current = isTargetActive;
    if (wasActive && !isTargetActive) {
      const map = mapRef.current;
      if (!map) return;
      cleanupAllVisuals(map);
    }
  }, [isTargetActive, cleanupAllVisuals]);

  // ═══ cleanupKey — force cleanup between successive searches ═══
  const prevCleanupKeyRef = useRef(cleanupKey);
  useEffect(() => {
    if (cleanupKey === prevCleanupKeyRef.current) return;
    prevCleanupKeyRef.current = cleanupKey;
    const map = mapRef.current;
    if (!map) return;
    cleanupAllVisuals(map);
  }, [cleanupKey, cleanupAllVisuals]);

  // Ref to track isTargetActive for timeout overrides
  const isTargetActiveRef = useRef(isTargetActive);
  isTargetActiveRef.current = isTargetActive;

  // ═══ B — Marqueurs dynamiques de proximité + cercle de rayon ═══
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clean up previous proximity layers
    ["proximity-radius-fill", "proximity-radius-line", "proximity-unit-markers", "proximity-unit-labels", "proximity-structure-markers"]
      .forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    ["proximity-radius-src", "proximity-markers-src"].forEach(s => { try { map.removeSource(s); } catch { /* */ } });

    if (!proximityTarget) return;

    // Generate circle GeoJSON (64-point polygon)
    const circleCoords: [number, number][] = [];
    const steps = 64;
    const kmToLat = 1 / 111.32;
    const kmToLng = 1 / (111.32 * Math.cos(proximityTarget.lat * Math.PI / 180));
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * 2 * Math.PI;
      circleCoords.push([
        proximityTarget.lng + proximityRadius * kmToLng * Math.cos(angle),
        proximityTarget.lat + proximityRadius * kmToLat * Math.sin(angle),
      ]);
    }

    map.addSource("proximity-radius-src", {
      type: "geojson",
      data: {
        type: "Feature", properties: {},
        geometry: { type: "Polygon", coordinates: [circleCoords] },
      },
    });

    const dark = isDarkRef.current;
    map.addLayer({
      id: "proximity-radius-fill",
      type: "fill",
      source: "proximity-radius-src",
      paint: {
        "fill-color": dark ? "hsla(45, 90%, 55%, 0.06)" : "hsla(214, 84%, 56%, 0.06)",
        "fill-opacity": 1,
      },
    });
    map.addLayer({
      id: "proximity-radius-line",
      type: "line",
      source: "proximity-radius-src",
      paint: {
        "line-color": dark ? "hsla(45, 90%, 55%, 0.4)" : "hsla(214, 84%, 56%, 0.4)",
        "line-width": 1.5,
        "line-dasharray": [4, 3],
      },
    });

    // Proximity markers (units + structures within radius)
    const haversine = (lat1: number, lon1: number, lat2: number, lon2: number) => {
      const R = 6371;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };
    const nearUnits = units.filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0 &&
      haversine(proximityTarget.lat, proximityTarget.lng, u.lat, u.lng) <= proximityRadius);
    const nearStructs = structures.filter(s => s.isOpen &&
      haversine(proximityTarget.lat, proximityTarget.lng, s.lat, s.lng) <= proximityRadius);

    const markerFeatures: GeoJSON.Feature[] = [
      ...nearUnits.map(u => ({
        type: "Feature" as const,
        properties: { id: u.id, label: u.callsign, markerType: "unit", unitType: u.type },
        geometry: { type: "Point" as const, coordinates: [u.lng, u.lat] },
      })),
      ...nearStructs.map(s => ({
        type: "Feature" as const,
        properties: { id: s.id, label: s.name, markerType: "structure" },
        geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
      })),
    ];

    map.addSource("proximity-markers-src", {
      type: "geojson",
      data: { type: "FeatureCollection", features: markerFeatures },
    });

    // Unit proximity markers — larger halo circles
    map.addLayer({
      id: "proximity-unit-markers",
      type: "circle",
      source: "proximity-markers-src",
      filter: ["==", ["get", "markerType"], "unit"],
      paint: {
        "circle-radius": 14,
        "circle-color": "transparent",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": [
          "match", ["get", "unitType"],
          "police", CATEGORY_COLORS.police,
          "pompier", CATEGORY_COLORS.pompier,
          CATEGORY_COLORS.medical
        ],
        "circle-stroke-opacity": 0.7,
      },
    });

    map.addLayer({
      id: "proximity-unit-labels",
      type: "symbol",
      source: "proximity-markers-src",
      filter: ["==", ["get", "markerType"], "unit"],
      layout: {
        "text-field": ["get", "label"],
        "text-font": ["DIN Pro Medium", "Arial Unicode MS Bold"],
        "text-size": 9,
        "text-offset": [0, 2],
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": dark ? "hsla(45, 90%, 70%, 0.9)" : "hsla(214, 84%, 40%, 0.9)",
        "text-halo-color": dark ? "hsla(0, 0%, 6%, 0.8)" : "hsla(0, 0%, 100%, 0.8)",
        "text-halo-width": 1,
      },
    });

    map.addLayer({
      id: "proximity-structure-markers",
      type: "circle",
      source: "proximity-markers-src",
      filter: ["==", ["get", "markerType"], "structure"],
      paint: {
        "circle-radius": 16,
        "circle-color": "transparent",
        "circle-stroke-width": 2,
        "circle-stroke-color": dark ? "hsla(142, 71%, 45%, 0.6)" : "hsla(142, 71%, 35%, 0.5)",
        "circle-stroke-opacity": 0.7,
      },
    });

  }, [proximityTarget, proximityRadius, mapReady, units, structures]);

  // ═══ E — Context Circles (concentric zones) ═══
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clean previous
    cleanupContextVisuals(map);

    if (!contextCircles) return;

    const { lat, lng, radii } = contextCircles;
    const dark = isDarkRef.current;
    const steps = 64;
    const kmToLat = 1 / 111.32;
    const kmToLng = 1 / (111.32 * Math.cos(lat * Math.PI / 180));

    const colors = [
      { fill: dark ? "hsla(142, 71%, 45%, 0.08)" : "hsla(142, 71%, 45%, 0.06)", line: dark ? "hsla(142, 71%, 55%, 0.5)" : "hsla(142, 71%, 40%, 0.4)" },
      { fill: dark ? "hsla(45, 90%, 55%, 0.06)" : "hsla(45, 90%, 50%, 0.05)", line: dark ? "hsla(45, 90%, 60%, 0.45)" : "hsla(45, 90%, 45%, 0.35)" },
      { fill: dark ? "hsla(25, 90%, 55%, 0.04)" : "hsla(25, 90%, 50%, 0.04)", line: dark ? "hsla(25, 90%, 60%, 0.4)" : "hsla(25, 90%, 45%, 0.3)" },
    ];

    // Add circles with staggered animation
    radii.forEach((radius, i) => {
      const circleCoords: [number, number][] = [];
      for (let s = 0; s <= steps; s++) {
        const angle = (s / steps) * 2 * Math.PI;
        circleCoords.push([
          lng + radius * kmToLng * Math.cos(angle),
          lat + radius * kmToLat * Math.sin(angle),
        ]);
      }

      const srcId = `context-circle-src-${i}`;
      const fillId = `context-circle-fill-${i}`;
      const lineId = `context-circle-line-${i}`;

      // Stagger appearance
      setTimeout(() => {
        if (!mapRef.current) return;
        try {
          map.addSource(srcId, {
            type: "geojson",
            data: {
              type: "Feature", properties: {},
              geometry: { type: "Polygon", coordinates: [circleCoords] },
            },
          });

          // Insert below symbol layers
          const firstSymbol = map.getStyle().layers?.find(l => l.type === "symbol")?.id;

          map.addLayer({
            id: fillId,
            type: "fill",
            source: srcId,
            paint: {
              "fill-color": colors[i]?.fill || "hsla(0, 0%, 50%, 0.05)",
              "fill-opacity": 0, // starts invisible
            },
          }, firstSymbol);

          map.addLayer({
            id: lineId,
            type: "line",
            source: srcId,
            paint: {
              "line-color": colors[i]?.line || "hsla(0, 0%, 50%, 0.3)",
              "line-width": 1.5,
              "line-dasharray": [4, 3],
              "line-opacity": 0,
            },
          }, firstSymbol);

          // Fade in animation
          let opacity = 0;
          const fadeIn = () => {
            opacity = Math.min(opacity + 0.05, 1);
            try {
              map.setPaintProperty(fillId, "fill-opacity", opacity);
              map.setPaintProperty(lineId, "line-opacity", opacity);
            } catch { /* */ }
            if (opacity < 1) requestAnimationFrame(fadeIn);
          };
          requestAnimationFrame(fadeIn);
        } catch { /* source may already exist */ }
      }, i * 400); // stagger: 0ms, 400ms, 800ms
    });

    // Gentle pulsation after all circles appear
    const pulseStart = performance.now();
    let pulseFrame: number;
    const animatePulse = (now: number) => {
      const elapsed = (now - pulseStart) / 1000;
      if (elapsed < 1.5) { // wait for all circles to appear
        pulseFrame = requestAnimationFrame(animatePulse);
        return;
      }
      const pulse = 0.7 + 0.3 * Math.sin(elapsed * 1.5);
      radii.forEach((_, i) => {
        try {
          map.setPaintProperty(`context-circle-line-${i}`, "line-opacity", pulse);
        } catch { /* */ }
      });
      pulseFrame = requestAnimationFrame(animatePulse);
    };
    pulseFrame = requestAnimationFrame(animatePulse);
    (map as any).__contextPulseFrame = pulseFrame;

  }, [contextCircles, mapReady, cleanupContextVisuals]);

  // ═══ F — Specialized Radii (per unit type) ═══
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clean previous specialized layers
    ["medical", "police", "pompier"].forEach(type => {
      try { map.removeLayer(`specialized-radius-fill-${type}`); } catch { /* */ }
      try { map.removeLayer(`specialized-radius-line-${type}`); } catch { /* */ }
      try { map.removeSource(`specialized-radius-src-${type}`); } catch { /* */ }
    });

    if (!specializedRadii || !contextCircles) return;

    const { lat, lng } = contextCircles;
    const dark = isDarkRef.current;
    const steps = 64;
    const kmToLat = 1 / 111.32;
    const kmToLng = 1 / (111.32 * Math.cos(lat * Math.PI / 180));
    const radius = 5; // 5km radius for specialized

    const typeConfig: Record<string, { fill: string; line: string }> = {
      medical: {
        fill: dark ? "hsla(214, 84%, 56%, 0.06)" : "hsla(214, 84%, 56%, 0.04)",
        line: dark ? "hsla(214, 84%, 65%, 0.5)" : "hsla(214, 84%, 50%, 0.4)",
      },
      police: {
        fill: dark ? "hsla(45, 90%, 55%, 0.06)" : "hsla(45, 90%, 50%, 0.04)",
        line: dark ? "hsla(45, 90%, 65%, 0.5)" : "hsla(45, 90%, 45%, 0.4)",
      },
      pompier: {
        fill: dark ? "hsla(0, 72%, 55%, 0.06)" : "hsla(0, 72%, 50%, 0.04)",
        line: dark ? "hsla(0, 72%, 65%, 0.5)" : "hsla(0, 72%, 50%, 0.4)",
      },
    };

    Object.entries(specializedRadii).forEach(([type, active]) => {
      if (!active || !typeConfig[type]) return;

      const circleCoords: [number, number][] = [];
      for (let s = 0; s <= steps; s++) {
        const angle = (s / steps) * 2 * Math.PI;
        circleCoords.push([
          lng + radius * kmToLng * Math.cos(angle),
          lat + radius * kmToLat * Math.sin(angle),
        ]);
      }

      const srcId = `specialized-radius-src-${type}`;
      const fillId = `specialized-radius-fill-${type}`;
      const lineId = `specialized-radius-line-${type}`;

      try {
        const firstSymbol = map.getStyle().layers?.find(l => l.type === "symbol")?.id;

        map.addSource(srcId, {
          type: "geojson",
          data: {
            type: "Feature", properties: {},
            geometry: { type: "Polygon", coordinates: [circleCoords] },
          },
        });

        map.addLayer({ id: fillId, type: "fill", source: srcId, paint: { "fill-color": typeConfig[type].fill, "fill-opacity": 0.8 } }, firstSymbol);
        map.addLayer({ id: lineId, type: "line", source: srcId, paint: { "line-color": typeConfig[type].line, "line-width": 2, "line-dasharray": [6, 4] } }, firstSymbol);
      } catch { /* */ }
    });

  }, [specializedRadii, contextCircles, mapReady]);

  // ═══ G — Avenue Corridor + Segments + Access Points ═══
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    cleanupCorridorVisuals(map);
    if (!avenueAnalysis) return;

    const dark = isDarkRef.current;
    const coords = avenueAnalysis.coordinates;
    if (coords.length < 2) return;

    const widthKm = (avenueAnalysis.corridor.widthM || corridorWidth) / 1000;
    const kmToLat = 1 / 111.32;
    const midLat = (coords[0][1] + coords[coords.length - 1][1]) / 2;
    const kmToLng = 1 / (111.32 * Math.cos(midLat * Math.PI / 180));

    // Build corridor polygon
    const leftSide: [number, number][] = [];
    const rightSide: [number, number][] = [];
    for (let i = 0; i < coords.length; i++) {
      let dx = 0, dy = 0;
      if (i < coords.length - 1) { dx = coords[i + 1][0] - coords[i][0]; dy = coords[i + 1][1] - coords[i][1]; }
      else { dx = coords[i][0] - coords[i - 1][0]; dy = coords[i][1] - coords[i - 1][1]; }
      const len = Math.sqrt(dx * dx + dy * dy) || 1e-10;
      const nx = -dy / len, ny = dx / len;
      leftSide.push([coords[i][0] + widthKm * kmToLng * nx, coords[i][1] + widthKm * kmToLat * ny]);
      rightSide.push([coords[i][0] - widthKm * kmToLng * nx, coords[i][1] - widthKm * kmToLat * ny]);
    }
    rightSide.reverse();
    const corridorRing = [...leftSide, ...rightSide, leftSide[0]];
    const firstSymbol = map.getStyle().layers?.find(l => l.type === "symbol")?.id;

    map.addSource("corridor-src", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [corridorRing] } } });
    map.addLayer({ id: "corridor-fill", type: "fill", source: "corridor-src", paint: { "fill-color": dark ? "hsla(45, 90%, 55%, 0.08)" : "hsla(214, 84%, 56%, 0.06)", "fill-opacity": 0 } }, firstSymbol);
    map.addLayer({ id: "corridor-line", type: "line", source: "corridor-src", paint: { "line-color": dark ? "hsla(45, 90%, 55%, 0.35)" : "hsla(214, 84%, 56%, 0.3)", "line-width": 1.5, "line-dasharray": [6, 4], "line-opacity": 0 } }, firstSymbol);

    // Fade in — tracked RAF
    let corrOp = 0;
    const fadeCorr = () => {
      corrOp = Math.min(corrOp + 0.03, 1);
      try { map.setPaintProperty("corridor-fill", "fill-opacity", corrOp); map.setPaintProperty("corridor-line", "line-opacity", corrOp); } catch { /* */ }
      if (corrOp < 1) { (map as any).__corridorFadeFrame = requestAnimationFrame(fadeCorr); }
    };
    (map as any).__corridorFadeFrame = requestAnimationFrame(fadeCorr);

    // Colored segments by risk
    const segFeatures: GeoJSON.Feature[] = avenueAnalysis.segments.map(seg => ({ type: "Feature" as const, properties: { risk: seg.riskScore }, geometry: { type: "LineString", coordinates: [seg.startCoord, seg.endCoord] } }));
    map.addSource("corridor-segments-src", { type: "geojson", data: { type: "FeatureCollection", features: segFeatures } });
    map.addLayer({ id: "corridor-segments", type: "line", source: "corridor-segments-src", paint: { "line-color": ["interpolate", ["linear"], ["get", "risk"], 0, "#22c55e", 0.3, "#facc15", 0.6, "#f97316", 0.8, "#ef4444"], "line-width": 5, "line-opacity": 0 } }, firstSymbol);
    const segTimeout = setTimeout(() => {
      let segOp = 0;
      const fadeSeg = () => {
        segOp = Math.min(segOp + 0.04, 0.85);
        try { map.setPaintProperty("corridor-segments", "line-opacity", segOp); } catch { /* */ }
        if (segOp < 0.85) { (map as any).__segmentFadeFrame = requestAnimationFrame(fadeSeg); }
      };
      (map as any).__segmentFadeFrame = requestAnimationFrame(fadeSeg);
    }, 500);

    // Track all stagger timeouts for cleanup
    const markerTimeouts: number[] = [segTimeout as unknown as number];

    // Access point markers
    const markers: mapboxgl.Marker[] = [];
    avenueAnalysis.accessPoints.forEach((ap, i) => {
      const tid = setTimeout(() => { if (!mapRef.current) return; const el = document.createElement("div"); const isRec = ap.type === "recommended";
        el.innerHTML = `<div style="background:${isRec ? (dark ? '#FAC748' : 'hsl(214,84%,56%)') : (dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.08)')};color:${isRec ? '#000' : (dark ? '#e5e7eb' : '#1f2937')};padding:2px 6px;border-radius:4px;font-size:9px;font-weight:700;font-family:'IBM Plex Sans',sans-serif;border:1px solid ${isRec ? (dark ? '#FAC748' : 'hsl(214,84%,56%)') : (dark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)')};white-space:nowrap;${isRec ? 'box-shadow:0 0 12px rgba(250,199,72,0.4);' : ''}">${isRec ? '★ ' : ''}${ap.label}</div>`;
        markers.push(new mapboxgl.Marker({ element: el, anchor: "bottom" }).setLngLat(ap.coord).addTo(map));
      }, 800 + i * 150) as unknown as number;
      markerTimeouts.push(tid);
    });
    (map as any).__corridorAccessMarkers = markers;

    // Intersection node markers
    const intMarkers: mapboxgl.Marker[] = [];
    avenueAnalysis.intersections.forEach((inter, i) => {
      const tid = setTimeout(() => { if (!mapRef.current) return; const el = document.createElement("div");
        el.style.cssText = `width:10px;height:10px;border-radius:50%;background:${dark ? 'rgba(250,199,72,0.6)' : 'hsla(214,84%,56%,0.5)'};border:2px solid ${dark ? '#FAC748' : 'hsl(214,84%,56%)'};box-shadow:0 0 8px ${dark ? 'rgba(250,199,72,0.4)' : 'hsla(214,84%,56%,0.3)'};`;
        intMarkers.push(new mapboxgl.Marker({ element: el, anchor: "center" }).setLngLat(inter.coord).addTo(map));
      }, 1000 + i * 100) as unknown as number;
      markerTimeouts.push(tid);
    });
    (map as any).__corridorIntersectionMarkers = intMarkers;
    (map as any).__corridorMarkerTimeouts = markerTimeouts;
  }, [avenueAnalysis, corridorWidth, mapReady, cleanupCorridorVisuals]);

  // ═══ C — Routage Mapbox Directions API ═══
  const onRouteResultRef = useRef(onRouteResult);
  onRouteResultRef.current = onRouteResult;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clean up previous route layers
    ["route-main", "route-main-casing", "route-alt-0", "route-alt-1", "route-ant-trail"]
      .forEach(l => { try { map.removeLayer(l); } catch { /* */ } });
    ["route-main-src", "route-alt-0-src", "route-alt-1-src"].forEach(s => { try { map.removeSource(s); } catch { /* */ } });
    try { cancelAnimationFrame((map as any).__routeAntFrame); } catch { /* */ }
    document.querySelector(".route-info-panel")?.remove();

    if (!routeRequest) {
      onRouteResultRef.current?.(null);
      routeGeometriesRef.current = { main: null, alts: [] };
      return;
    }

    const { fromLat, fromLng, toLat, toLng, label } = routeRequest;

    const fetchRoute = async () => {
      try {
        const coordsStr = `${fromLng},${fromLat};${toLng},${toLat}`;
        const drivingUrl = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordsStr}?alternatives=true&geometries=geojson&overview=full&annotations=congestion&access_token=${MAPBOX_TOKEN}`;
        const walkingUrl = `https://api.mapbox.com/directions/v5/mapbox/walking/${coordsStr}?geometries=geojson&overview=false&access_token=${MAPBOX_TOKEN}`;

        const [drivingRes, walkingRes] = await Promise.all([fetch(drivingUrl), fetch(walkingUrl)]);
        const [data, walkingData] = await Promise.all([drivingRes.json(), walkingRes.json()]);

        if (!data.routes?.length) return;

        const walkingRoute = walkingData.routes?.[0];
        const walkingDuration = walkingRoute?.duration;
        const walkingDistance = walkingRoute?.distance;

        const dark = isDarkRef.current;
        const mainRoute = data.routes[0];
        const mainGeo = mainRoute.geometry;
        const congestion: string[] = mainRoute.legs?.[0]?.annotation?.congestion || [];

        // Compute congestion stats
        const total = congestion.length || 1;
        const counts = { low: 0, moderate: 0, heavy: 0, severe: 0 };
        congestion.forEach(c => {
          if (c === "severe") counts.severe++;
          else if (c === "heavy") counts.heavy++;
          else if (c === "moderate") counts.moderate++;
          else counts.low++;
        });
        const congestionPercent = {
          low: Math.round((counts.low / total) * 100),
          moderate: Math.round((counts.moderate / total) * 100),
          heavy: Math.round((counts.heavy / total) * 100),
          severe: Math.round((counts.severe / total) * 100),
        };
        const dominantLevel = counts.severe > total * 0.2 ? "severe" : counts.heavy > total * 0.3 ? "heavy" : counts.moderate > total * 0.3 ? "moderate" : "low";

        // Build alternatives data
        const alternatives = data.routes.slice(1, 3).map((alt: any) => {
          const altCong: string[] = alt.legs?.[0]?.annotation?.congestion || [];
          const altTotal = altCong.length || 1;
          const altCounts = { severe: 0, heavy: 0, moderate: 0, low: 0 };
          altCong.forEach((c: string) => { if (c in altCounts) altCounts[c as keyof typeof altCounts]++; else altCounts.low++; });
          const altLevel = altCounts.severe > altTotal * 0.2 ? "severe" : altCounts.heavy > altTotal * 0.3 ? "heavy" : altCounts.moderate > altTotal * 0.3 ? "moderate" : "low";
          return { duration: alt.duration, distance: alt.distance, congestionLevel: altLevel };
        });

        // Send result to parent via callback
        onRouteResultRef.current?.({
          duration: mainRoute.duration,
          distance: mainRoute.distance,
          label,
          alternativesCount: data.routes.length - 1,
          congestionLevel: dominantLevel as any,
          congestionPercent,
          alternatives,
          walkingDuration,
          walkingDistance,
        });

        // Build source data
        let mainSourceData: GeoJSON.GeoJSON;
        let useSegmentColors = false;

        if (congestion.length > 0 && mainGeo.coordinates.length > 1) {
          const segments: GeoJSON.Feature[] = [];
          for (let i = 0; i < Math.min(congestion.length, mainGeo.coordinates.length - 1); i++) {
            const level = congestion[i];
            const color = dark
              ? (level === "severe" ? "#f87171" : level === "heavy" ? "#fb923c" : level === "moderate" ? "#facc15" : "#4ade80")
              : (level === "severe" ? "#ef4444" : level === "heavy" ? "#f97316" : level === "moderate" ? "#eab308" : "#22c55e");
            segments.push({
              type: "Feature",
              properties: { color },
              geometry: { type: "LineString", coordinates: [mainGeo.coordinates[i], mainGeo.coordinates[i + 1]] },
            });
          }
          mainSourceData = { type: "FeatureCollection", features: segments };
          useSegmentColors = true;
        } else {
          mainSourceData = { type: "Feature", properties: {}, geometry: mainGeo };
        }

        map.addSource("route-main-src", { type: "geojson", data: mainSourceData as any });

        // Find first symbol layer to insert route BELOW markers
        const firstSymbolLayer = map.getStyle().layers?.find(l => l.type === "symbol" || l.type === "circle")?.id;

        // Casing — below markers
        map.addLayer({
          id: "route-main-casing",
          type: "line",
          source: "route-main-src",
          paint: {
            "line-color": dark ? "hsla(0, 0%, 0%, 0.6)" : "hsla(0, 0%, 100%, 0.6)",
            "line-width": 10,
            "line-blur": 1,
          },
        }, firstSymbolLayer);

        // Main route — below markers
        map.addLayer({
          id: "route-main",
          type: "line",
          source: "route-main-src",
          paint: {
            "line-color": useSegmentColors ? ["get", "color"] : (dark ? "#FAC748" : "hsl(214, 84%, 56%)"),
            "line-width": 5,
            "line-opacity": 0.9,
          },
        }, firstSymbolLayer);

        // Store geometries for alt route swapping
        const altGeometries: any[] = [];

        // Alternative routes — below markers
        for (let i = 1; i < Math.min(data.routes.length, 3); i++) {
          const altRoute = data.routes[i];
          altGeometries.push(altRoute.geometry);
          const srcId = `route-alt-${i - 1}-src`;
          const layerId = `route-alt-${i - 1}`;
          map.addSource(srcId, {
            type: "geojson",
            data: { type: "Feature", properties: {}, geometry: altRoute.geometry },
          });
          map.addLayer({
            id: layerId,
            type: "line",
            source: srcId,
            paint: {
              "line-color": dark ? "rgba(250, 199, 72, 0.5)" : "hsla(214, 50%, 60%, 0.3)",
              "line-width": 3,
              "line-dasharray": [3, 3],
            },
          }, firstSymbolLayer);
        }

        routeGeometriesRef.current = { main: mainGeo, alts: altGeometries };

        // Fit bounds with asymmetric padding
        const allCoords = mainGeo.coordinates as [number, number][];
        const bounds = new mapboxgl.LngLatBounds();
        allCoords.forEach((c: [number, number]) => bounds.extend(c));
        map.fitBounds(bounds, { padding: { top: 120, bottom: 300, left: 100, right: 380 }, duration: 1500, pitch: 30 });

      } catch (err) {
        console.warn("Routing error:", err);
      }
    };

    fetchRoute();
  }, [routeRequest, mapReady]);

  // ═══ D — Route alternative swap ═══
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const { main, alts } = routeGeometriesRef.current;
    if (!main || alts.length === 0) return;

    const dark = isDarkRef.current;

    if (selectedAlternativeIndex != null && selectedAlternativeIndex >= 0 && selectedAlternativeIndex < alts.length) {
      // Swap: show selected alt as main route, main as dashed
      const selectedGeo = alts[selectedAlternativeIndex];
      const mainSrc = map.getSource("route-main-src") as mapboxgl.GeoJSONSource | undefined;
      if (mainSrc) {
        mainSrc.setData({ type: "Feature", properties: {}, geometry: selectedGeo });
      }
      try {
        map.setPaintProperty("route-main", "line-color", dark ? "#FAC748" : "hsl(214, 84%, 56%)");
        map.setPaintProperty("route-main", "line-width", 5);
        map.setPaintProperty("route-main", "line-dasharray", null as any);
      } catch { /* */ }

      // Update alt sources: show original main in the swapped alt's slot
      for (let i = 0; i < alts.length; i++) {
        const altSrc = map.getSource(`route-alt-${i}-src`) as mapboxgl.GeoJSONSource | undefined;
        if (altSrc) {
          if (i === selectedAlternativeIndex) {
            altSrc.setData({ type: "Feature", properties: {}, geometry: main });
          } else {
            altSrc.setData({ type: "Feature", properties: {}, geometry: alts[i] });
          }
        }
      }

      // Fit bounds to new main
      const coords = selectedGeo.coordinates as [number, number][];
      const bounds = new mapboxgl.LngLatBounds();
      coords.forEach((c: [number, number]) => bounds.extend(c));
      map.fitBounds(bounds, { padding: { top: 120, bottom: 300, left: 100, right: 380 }, duration: 1000, pitch: 30 });
    } else {
      // Reset to original
      const mainSrc = map.getSource("route-main-src") as mapboxgl.GeoJSONSource | undefined;
      if (mainSrc) {
        mainSrc.setData({ type: "Feature", properties: {}, geometry: main });
      }
      try {
        map.setPaintProperty("route-main", "line-color", dark ? "#FAC748" : "hsl(214, 84%, 56%)");
      } catch { /* */ }
      for (let i = 0; i < alts.length; i++) {
        const altSrc = map.getSource(`route-alt-${i}-src`) as mapboxgl.GeoJSONSource | undefined;
        if (altSrc) altSrc.setData({ type: "Feature", properties: {}, geometry: alts[i] });
      }
    }
  }, [selectedAlternativeIndex, mapReady]);


  return (
    <>
      <div ref={mapContainer} className="absolute inset-0" />
      {!mapReady && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-background">
          <Skeleton className="absolute inset-0 rounded-none" />
          <div className="z-20 flex items-center gap-2 text-xs text-muted-foreground">
            <div className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            Chargement de la carte…
          </div>
        </div>
      )}
      {renderSearchBar?.(simpleFlyTo)}
      {mapReady && (
        <>
          {/* Légende interactive */}
          <div className="absolute bottom-20 left-3 z-10">
            <MapRadarLegend
              layers={layers}
              hasAvenueAnalysis={!!avenueAnalysis}
              hasRoute={!!routeRequest}
              isOpen={legendOpen}
              onToggle={() => setLegendOpen(o => !o)}
            />
          </div>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => {
                    mapRef.current?.flyTo({ center: KINSHASA_CENTER, zoom: 12, pitch: 0, bearing: 0 });
                  }}
                  className="absolute bottom-8 right-3 z-10 flex items-center justify-center w-8 h-8 rounded-md bg-card/90 backdrop-blur-sm border border-border shadow-md hover:bg-accent transition-colors"
                >
                  <LocateFixed className="w-4 h-4 text-foreground" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">Recentrer sur Kinshasa</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </>
      )}
    </>
  );
}
