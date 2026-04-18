/**
 * ProximityTerminal — Panneau HUD draggable/resizable pour aide à la décision opérationnelle
 * Affiche unités, structures de santé (DB + Mapbox POI) et volontaires dans un rayon configurable
 */

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { X, Radio, Building2, Users, Shield, Flame, Hospital, Navigation, ChevronUp, ChevronDown, GripVertical, Route, Phone, Eye, Loader2, Car, Footprints, BedDouble, Battery, Baby, Pill, HeartPulse, Filter, Signal } from "lucide-react";
import { cn } from "@/lib/utils";
import { haversineDistance } from "@/lib/geo";
import type { Unit, Structure, StructureType } from "@/types/models";
import { structureTypeLabels } from "@/types/models";
import { supabase } from "@/integrations/supabase/client";
import { getOperatorInfo } from "@/hooks/useCellTowers";
import { getNetworkDensityStats } from "@/lib/cellTowerAnalysis";
import { getMapboxAccessToken } from "@/config/mapbox";

const MAPBOX_TOKEN = getMapboxAccessToken();

interface ProximityTerminalProps {
  target: { lat: number; lng: number; label: string } | null;
  units: Unit[];
  structures: Structure[];
  cellTowers?: import("@/types/models").CellTower[];
  onClose: () => void;
  onSelectUnit?: (id: string) => void;
  onSelectStructure?: (id: string) => void;
  onNavigateModule?: (module: string, id?: string) => void;
  onRadiusChange?: (radius: number) => void;
  onRouteRequest?: (fromLat: number, fromLng: number, toLat: number, toLng: number, label: string) => void;
}

interface NearbyVolunteer {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  phone: string | null;
  lat: number;
  lng: number;
  battery: number | null;
  speed: number | null;
  distance: number;
  eta: number;
}

interface MapboxPOI {
  id: string;
  name: string;
  type: StructureType;
  lat: number;
  lng: number;
  address: string;
  phone: string;
  source: "mapbox";
  distance: number;
  eta: number;
  isRealDistance: boolean;
}

const RADIUS_OPTIONS = [2, 5, 10, 20];
const TABS = ["units", "structures", "volontaires", "réseau"] as const;
type Tab = typeof TABS[number];

const STATUS_LABELS: Record<string, string> = {
  available: "Disponible", en_intervention: "En intervention", en_patrouille: "En patrouille",
  en_pause: "En pause", hors_ligne: "Hors ligne",
};

const TYPE_ICONS: Record<string, typeof Shield> = {
  police: Shield, pompier: Flame, medical: Hospital,
};

/** Lucide icons for structure types */
const STRUCTURE_TYPE_ICONS: Record<string, typeof Hospital> = {
  hopital: Hospital,
  centre_sante: HeartPulse,
  maternite: Baby,
  pharmacie: Pill,
  police: Shield,
  pompier: Flame,
  base_emu: Building2,
};

const STRUCTURE_TYPE_COLORS: Record<string, string> = {
  hopital: "text-destructive",
  centre_sante: "text-primary",
  maternite: "text-[hsl(330,80%,55%)]",
  pharmacie: "text-success",
  police: "text-police",
  pompier: "text-pompier",
  base_emu: "text-warning",
};

const FILTER_TYPES: Array<{ key: string; label: string }> = [
  { key: "all", label: "Tous" },
  { key: "hopital", label: "Hôpital" },
  { key: "pharmacie", label: "Pharmacie" },
  { key: "maternite", label: "Maternité" },
  { key: "centre_sante", label: "Centre de Santé" },
  { key: "police", label: "Commissariat" },
  { key: "pompier", label: "Caserne" },
  { key: "base_emu", label: "Base EMU" },
];

const MIN_W = 380;
const MIN_H = 160;
const MAX_W = 1200;
const MAX_H = 700;

type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "se" | "sw" | "nw" | null;

export function ProximityTerminal({
  target, units, structures, cellTowers = [], onClose, onSelectUnit, onSelectStructure, onNavigateModule,
  onRadiusChange, onRouteRequest,
}: ProximityTerminalProps) {
  const [radius, setRadius] = useState(5);
  const [tab, setTab] = useState<Tab>("units");
  const [collapsed, setCollapsed] = useState(false);
  const [volunteers, setVolunteers] = useState<NearbyVolunteer[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [realDistances, setRealDistances] = useState<Map<string, { distance: number; eta: number }>>(new Map());
  const [walkingDistances, setWalkingDistances] = useState<Map<string, { distance: number; eta: number }>>(new Map());
  const [loadingDistances, setLoadingDistances] = useState(false);
  const [structureFilter, setStructureFilter] = useState("all");
  const [mapboxPois, setMapboxPois] = useState<MapboxPOI[]>([]);
  const [loadingPois, setLoadingPois] = useState(false);

  const poiCacheRef = useRef<Map<string, MapboxPOI[]>>(new Map());

  const handleRadiusChange = (r: number) => {
    setRadius(r);
    onRadiusChange?.(r);
  };

  // ── Draggable + Resizable state ──
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ width: 640, height: 220 });
  const dragging = useRef(false);
  const resizeDir = useRef<ResizeDir>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const resizeStart = useRef({ x: 0, y: 0, w: 0, h: 0, posX: 0, posY: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  // Initialize position centered at bottom; reset when target changes
  useEffect(() => {
    if (!target) return;
    const clampX = Math.max(16, Math.min(window.innerWidth - size.width - 16, (window.innerWidth - size.width) / 2));
    const clampY = Math.max(48, Math.min(window.innerHeight - size.height - 16, window.innerHeight - size.height - 24));
    setPos({ x: clampX, y: clampY });
  }, [target]);

  // ── Drag handlers ──
  const onDragStart = useCallback((e: React.MouseEvent) => {
    if (resizeDir.current) return;
    e.preventDefault();
    dragging.current = true;
    dragOffset.current = {
      x: e.clientX - (pos?.x ?? 0),
      y: e.clientY - (pos?.y ?? 0),
    };
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
  }, [pos]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragging.current) {
        setPos({
          x: Math.max(0, Math.min(window.innerWidth - 100, e.clientX - dragOffset.current.x)),
          y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - dragOffset.current.y)),
        });
      }
      if (resizeDir.current && pos) {
        const dir = resizeDir.current;
        const dx = e.clientX - resizeStart.current.x;
        const dy = e.clientY - resizeStart.current.y;
        let newW = resizeStart.current.w;
        let newH = resizeStart.current.h;
        let newX = resizeStart.current.posX;
        let newY = resizeStart.current.posY;

        if (dir.includes("e")) newW = Math.max(MIN_W, Math.min(MAX_W, resizeStart.current.w + dx));
        if (dir.includes("w")) {
          newW = Math.max(MIN_W, Math.min(MAX_W, resizeStart.current.w - dx));
          newX = resizeStart.current.posX + (resizeStart.current.w - newW);
        }
        if (dir.includes("s")) newH = Math.max(MIN_H, Math.min(MAX_H, resizeStart.current.h + dy));
        if (dir.includes("n")) {
          newH = Math.max(MIN_H, Math.min(MAX_H, resizeStart.current.h - dy));
          newY = resizeStart.current.posY + (resizeStart.current.h - newH);
        }

        setSize({ width: newW, height: newH });
        setPos({ x: newX, y: newY });
      }
    };
    const onUp = () => {
      dragging.current = false;
      resizeDir.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [pos]);

  const onResizeEdge = useCallback((dir: ResizeDir) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizeDir.current = dir;
    resizeStart.current = { x: e.clientX, y: e.clientY, w: size.width, h: size.height, posX: pos?.x ?? 0, posY: pos?.y ?? 0 };
    const cursorMap: Record<string, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", se: "nwse-resize", sw: "nesw-resize", nw: "nwse-resize" };
    document.body.style.cursor = cursorMap[dir || "se"];
    document.body.style.userSelect = "none";
  }, [size, pos]);

  // ── Data fetching ──
  useEffect(() => {
    if (!target) return;
    const fetchVolunteers = async () => {
      const { data: rescuers } = await supabase
        .from("active_rescuers")
        .select("*")
        .eq("status", "active")
        .gte("updated_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
      if (!rescuers?.length) { setVolunteers([]); return; }
      const userIds = rescuers.map(r => r.user_id);
      const { data: users } = await supabase
        .from("users_directory")
        .select("auth_user_id, first_name, last_name, role, phone")
        .in("auth_user_id", userIds)
        .in("role", ["volontaire", "secouriste"]);
      const usersMap = new Map(users?.map(u => [u.auth_user_id, u]) || []);
      const result: NearbyVolunteer[] = rescuers
        .filter(r => usersMap.has(r.user_id))
        .map(r => {
          const u = usersMap.get(r.user_id)!;
          const dist = haversineDistance(target.lat, target.lng, r.lat, r.lng);
          return {
            id: r.id, firstName: u.first_name, lastName: u.last_name,
            role: u.role, phone: u.phone, lat: r.lat, lng: r.lng,
            battery: r.battery, speed: r.speed, distance: dist,
            eta: Math.round(dist * 3.5 + 2),
          };
        })
        .sort((a, b) => a.distance - b.distance);
      setVolunteers(result);
    };
    fetchVolunteers();
  }, [target]);

  // ── Fetch Mapbox POI (hospitals, pharmacies, clinics) ──
  useEffect(() => {
    if (!target) return;
    const cacheKey = `${target.lat.toFixed(3)},${target.lng.toFixed(3)}`;
    if (poiCacheRef.current.has(cacheKey)) {
      setMapboxPois(poiCacheRef.current.get(cacheKey)!);
      return;
    }

    const controller = new AbortController();
    const fetchPois = async () => {
      setLoadingPois(true);
      try {
        const poiTypes = [
          { query: "hospital", type: "hopital" as StructureType },
          { query: "pharmacy", type: "pharmacie" as StructureType },
          { query: "clinic", type: "centre_sante" as StructureType },
        ];
        const results = await Promise.all(
          poiTypes.map(async ({ query, type }) => {
            const url = `https://api.mapbox.com/search/geocode/v6/forward?q=${query}&proximity=${target.lng},${target.lat}&types=poi&limit=8&access_token=${MAPBOX_TOKEN}`;
            const res = await fetch(url, { signal: controller.signal });
            const data = await res.json();
            return (data.features || []).map((f: any) => ({
              id: `mapbox-${f.properties?.mapbox_id || f.id || Math.random().toString(36).slice(2)}`,
              name: f.properties?.name || f.properties?.full_address || "POI",
              type,
              lat: f.geometry?.coordinates?.[1] ?? 0,
              lng: f.geometry?.coordinates?.[0] ?? 0,
              address: f.properties?.full_address || f.properties?.place_formatted || "",
              phone: "",
              source: "mapbox" as const,
              distance: 0,
              eta: 0,
              isRealDistance: false,
            }));
          })
        );
        const allPois = results.flat().filter((p: MapboxPOI) => p.lat !== 0 && p.lng !== 0);

        // Deduplicate against DB structures (< 150m proximity)
        const deduped = allPois.filter((poi: MapboxPOI) =>
          !structures.some(s => haversineDistance(poi.lat, poi.lng, s.lat, s.lng) < 0.15)
        );

        // Compute distances
        const withDist = deduped.map((poi: MapboxPOI) => {
          const dist = haversineDistance(target.lat, target.lng, poi.lat, poi.lng);
          return { ...poi, distance: dist, eta: Math.round(dist * 4 + 3) };
        });

        poiCacheRef.current.set(cacheKey, withDist);
        setMapboxPois(withDist);
      } catch (err) {
        if ((err as any)?.name !== "AbortError") console.warn("POI fetch error:", err);
      } finally {
        setLoadingPois(false);
      }
    };
    fetchPois();
    return () => controller.abort();
  }, [target, structures]);

  const nearbyUnits = useMemo(() => {
    if (!target) return [];
    return units
      .filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0)
      .map(u => {
        const real = realDistances.get(`unit-${u.id}`);
        const hvDist = haversineDistance(target.lat, target.lng, u.lat, u.lng);
        return {
          ...u,
          distance: real?.distance ?? hvDist,
          eta: real?.eta ?? Math.round(hvDist * 3.5 + 2),
          isRealDistance: !!real,
        };
      })
      .filter(u => u.distance <= radius)
      .sort((a, b) => a.distance - b.distance);
  }, [target, units, radius, realDistances]);

  const nearbyStructures = useMemo(() => {
    if (!target) return [];
    const dbStructs = structures
      .filter(s => s.isOpen)
      .map(s => {
        const real = realDistances.get(`struct-${s.id}`);
        const hvDist = haversineDistance(target.lat, target.lng, s.lat, s.lng);
        return {
          ...s,
          distance: real?.distance ?? hvDist,
          eta: real?.eta ?? Math.round(hvDist * 4 + 3),
          isRealDistance: !!real,
          source: "db" as const,
        };
      })
      .filter(s => s.distance <= radius);

    const poiStructs = mapboxPois
      .filter(p => p.distance <= radius)
      .map(p => ({
        ...p,
        isOpen: true,
        capacity: 0,
        operatingHours: "",
        specialties: [] as any[],
        equipment: [] as string[],
        contactPerson: "",
        availableBeds: undefined as number | undefined,
        rating: undefined as number | undefined,
      }));

    const all = [...dbStructs, ...poiStructs].sort((a, b) => a.distance - b.distance);
    if (structureFilter === "all") return all;
    return all.filter(s => s.type === structureFilter);
  }, [target, structures, radius, realDistances, mapboxPois, structureFilter]);

  // ── Fetch real driving + walking distances via Mapbox Matrix API (debounced) ──
  useEffect(() => {
    if (!target) return;

    const debounceTimer = setTimeout(() => {
      const destinations = [
        ...units.filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0)
          .filter(u => haversineDistance(target.lat, target.lng, u.lat, u.lng) <= radius + 2)
          .map(u => ({ id: `unit-${u.id}`, lng: u.lng, lat: u.lat })),
        ...structures.filter(s => s.isOpen)
          .filter(s => haversineDistance(target.lat, target.lng, s.lat, s.lng) <= radius + 2)
          .map(s => ({ id: `struct-${s.id}`, lng: s.lng, lat: s.lat })),
      ];
      if (destinations.length === 0) { setRealDistances(new Map()); setWalkingDistances(new Map()); return; }

      const fetchMatrixForProfile = async (profile: string, batch: typeof destinations) => {
        const coords = [`${target.lng},${target.lat}`, ...batch.map(d => `${d.lng},${d.lat}`)].join(";");
        const url = `https://api.mapbox.com/directions-matrix/v1/mapbox/${profile}/${coords}?sources=0&annotations=duration,distance&access_token=${MAPBOX_TOKEN}`;
        const res = await fetch(url);
        return res.json();
      };

      const fetchAllDistances = async () => {
        setLoadingDistances(true);
        try {
          const batches: typeof destinations[] = [];
          for (let i = 0; i < destinations.length; i += 24) {
            batches.push(destinations.slice(i, i + 24));
          }

          const drivingMap = new Map<string, { distance: number; eta: number }>();
          const walkMap = new Map<string, { distance: number; eta: number }>();

          for (const batch of batches) {
            const [drivingData, walkingData] = await Promise.all([
              fetchMatrixForProfile("driving-traffic", batch),
              fetchMatrixForProfile("walking", batch),
            ]);

            for (let j = 0; j < batch.length; j++) {
              const dDur = drivingData.durations?.[0]?.[j + 1];
              const dDist = drivingData.distances?.[0]?.[j + 1];
              if (dDur != null && dDist != null) {
                drivingMap.set(batch[j].id, { distance: dDist / 1000, eta: Math.round(dDur / 60) });
              }
              const wDur = walkingData.durations?.[0]?.[j + 1];
              const wDist = walkingData.distances?.[0]?.[j + 1];
              if (wDur != null && wDist != null) {
                walkMap.set(batch[j].id, { distance: wDist / 1000, eta: Math.round(wDur / 60) });
              }
            }
          }
          setRealDistances(drivingMap);
          setWalkingDistances(walkMap);
        } catch (err) {
          console.warn("Matrix API error:", err);
        } finally {
          setLoadingDistances(false);
        }
      };

      fetchAllDistances();
    }, 500);

    return () => clearTimeout(debounceTimer);
  }, [target, units, structures, radius]);

  const nearbyVolunteers = useMemo(() => {
    return volunteers.filter(v => v.distance <= radius);
  }, [volunteers, radius]);

  const nearbyTowers = useMemo(() => {
    if (!target || !cellTowers.length) return [];
    return cellTowers
      .map(t => ({ ...t, distance: haversineDistance(target.lat, target.lng, t.lat, t.lng) }))
      .filter(t => t.distance <= radius)
      .sort((a, b) => a.distance - b.distance);
  }, [target, cellTowers, radius]);

  const networkStats = useMemo(() => {
    if (!target || !cellTowers.length) return null;
    return getNetworkDensityStats(cellTowers, target.lat, target.lng);
  }, [target, cellTowers]);

  if (!target || !pos) return null;

  const counts = { units: nearbyUnits.length, structures: nearbyStructures.length, volontaires: nearbyVolunteers.length, "réseau": nearbyTowers.length };

  return (
    <div
      ref={containerRef}
      className="fixed z-30 bg-card/95 backdrop-blur-md border border-border rounded-lg overflow-hidden shadow-2xl"
      style={{
        left: pos.x,
        top: pos.y,
        width: size.width,
        height: collapsed ? 40 : size.height,
        transition: collapsed ? "height 0.3s ease" : undefined,
        animation: "terminal-slide-up 0.4s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {/* Resize edges — 4 sides + 4 corners */}
      {!collapsed && (
        <>
          <div className="absolute top-0 left-4 right-4 h-1 cursor-ns-resize z-40" onMouseDown={onResizeEdge("n")} />
          <div className="absolute bottom-0 left-4 right-4 h-1 cursor-ns-resize z-40" onMouseDown={onResizeEdge("s")} />
          <div className="absolute top-4 bottom-4 left-0 w-1 cursor-ew-resize z-40" onMouseDown={onResizeEdge("w")} />
          <div className="absolute top-4 bottom-4 right-0 w-1 cursor-ew-resize z-40" onMouseDown={onResizeEdge("e")} />
          <div className="absolute top-0 left-0 w-3 h-3 cursor-nwse-resize z-40" onMouseDown={onResizeEdge("nw")} />
          <div className="absolute top-0 right-0 w-3 h-3 cursor-nesw-resize z-40" onMouseDown={onResizeEdge("ne")} />
          <div className="absolute bottom-0 left-0 w-3 h-3 cursor-nesw-resize z-40" onMouseDown={onResizeEdge("sw")} />
          <div className="absolute bottom-0 right-0 w-3 h-3 cursor-nwse-resize z-40" onMouseDown={onResizeEdge("se")} />
        </>
      )}

      {/* Header — draggable */}
      <div
        className="flex items-center justify-between px-3 h-10 border-b border-border flex-shrink-0 gap-2 cursor-grab active:cursor-grabbing select-none"
        onMouseDown={onDragStart}
      >
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <Navigation className="w-3 h-3 text-warning animate-pulse flex-shrink-0" />
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-foreground truncate max-w-[180px]">
            {target.label.toUpperCase()}
          </span>
          <span className="text-[9px] font-mono text-muted-foreground flex-shrink-0 hidden sm:inline">
            {target.lat.toFixed(4)}°, {target.lng.toFixed(4)}°
          </span>
          {loadingDistances && <Loader2 className="w-3 h-3 text-muted-foreground animate-spin flex-shrink-0" />}
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {RADIUS_OPTIONS.map(r => (
            <button
              key={r}
              onClick={() => handleRadiusChange(r)}
              onMouseDown={e => e.stopPropagation()}
              className={cn(
                "px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded transition-colors",
                radius === r
                  ? "bg-warning/20 text-warning border border-warning/40"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent"
              )}
            >
              {r}km
            </button>
          ))}
          <div className="w-px h-4 bg-border mx-0.5" />
          <button onMouseDown={e => e.stopPropagation()} onClick={() => setCollapsed(!collapsed)} className="p-1 hover:bg-accent rounded text-muted-foreground">
            {collapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          <button onMouseDown={e => e.stopPropagation()} onClick={onClose} className="p-1 hover:bg-accent rounded text-muted-foreground hover:text-foreground">
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex h-[calc(100%-40px)] overflow-hidden">
          {/* Tabs */}
          <div className="flex flex-col border-r border-border w-28 flex-shrink-0">
            {TABS.map(t => {
              const Icon = t === "units" ? Radio : t === "structures" ? Building2 : t === "réseau" ? Signal : Users;
              const label = t === "units" ? "Unités" : t === "structures" ? "Structures" : t === "réseau" ? "Réseau" : "Volontaires";
              return (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cn(
                    "flex items-center gap-1.5 px-2.5 py-2 text-[10px] font-medium transition-colors text-left",
                    tab === t
                      ? "bg-warning/10 text-warning border-l-2 border-warning"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent border-l-2 border-transparent"
                  )}
                >
                  <Icon className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate">{label}</span>
                  <span className={cn(
                    "ml-auto text-[9px] font-mono font-bold min-w-[18px] text-center px-1 rounded-full flex-shrink-0",
                    counts[t] > 0 ? "text-success bg-success/15" : "text-muted-foreground bg-muted"
                  )}>
                    {counts[t]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0">
            {tab === "units" && (
              <div className="divide-y divide-border">
                {nearbyUnits.length === 0 ? (
                  <EmptyState icon={Radio} label={`Aucune unité dans ${radius} km`} />
                ) : nearbyUnits.map((u, i) => {
                  const TypeIcon = TYPE_ICONS[u.type] || Shield;
                  const isSelected = selectedItemId === `unit-${u.id}`;
                  return (
                    <div key={u.id} className="animate-fade-in" style={{ animationDelay: `${i * 40}ms` }}>
                      <button
                        onClick={() => {
                          setSelectedItemId(isSelected ? null : `unit-${u.id}`);
                          if (target && !isSelected) {
                            onRouteRequest?.(target.lat, target.lng, u.lat, u.lng, u.callsign);
                          }
                          onSelectUnit?.(u.id);
                        }}
                        className={cn(
                          "w-full grid grid-cols-[16px_20px_1fr_auto_60px_auto] items-center gap-2 px-3 py-2 hover:bg-accent/50 transition-colors text-left",
                          isSelected && "bg-primary/10 border-l-2 border-primary"
                        )}
                      >
                        <span className="text-[9px] font-mono font-bold text-warning/80 text-center">#{i + 1}</span>
                        <TypeIcon className={cn("w-3.5 h-3.5",
                          u.type === "police" ? "text-police" : u.type === "pompier" ? "text-pompier" : "text-medical"
                        )} />
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono font-bold text-foreground truncate">{u.callsign}</div>
                          <div className="text-[9px] text-muted-foreground truncate">{u.agentName}</div>
                        </div>
                        <div className={cn("text-[9px] font-medium whitespace-nowrap",
                          u.status === "available" ? "text-success" : u.status === "en_intervention" ? "text-warning" : "text-muted-foreground"
                        )}>
                          {STATUS_LABELS[u.status]}
                        </div>
                        <div className="text-right min-w-[70px]">
                          <div className="text-[10px] font-mono font-semibold text-foreground flex items-center justify-end gap-1">
                            <Car className="w-2.5 h-2.5 text-muted-foreground" /> {u.distance.toFixed(1)} km
                          </div>
                          <div className="text-[9px] text-muted-foreground">~{u.eta} min</div>
                          {walkingDistances.has(`unit-${u.id}`) && (
                            <div className="text-[9px] text-muted-foreground/70 flex items-center justify-end gap-1 mt-0.5">
                              <Footprints className="w-2 h-2" /> {walkingDistances.get(`unit-${u.id}`)!.distance.toFixed(1)} km · {walkingDistances.get(`unit-${u.id}`)!.eta} min
                            </div>
                          )}
                        </div>
                        <Route className={cn("w-3 h-3", isSelected ? "text-primary" : "text-muted-foreground/40")} />
                      </button>
                      {isSelected && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-accent/30 border-t border-border animate-fade-in">
                          {u.status === "available" && (
                            <button
                              onClick={(e) => { e.stopPropagation(); onNavigateModule?.("dispatch", u.id); }}
                              className="px-2 py-0.5 text-[8px] font-bold uppercase bg-primary text-primary-foreground rounded hover:bg-primary/90 flex items-center gap-1"
                            >
                              <Navigation className="w-2.5 h-2.5" /> Dispatcher
                            </button>
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); onNavigateModule?.("fleet", u.id); }}
                            className="px-2 py-0.5 text-[8px] font-bold uppercase bg-accent text-foreground rounded hover:bg-accent/80 flex items-center gap-1"
                          >
                            <Eye className="w-2.5 h-2.5" /> Fiche
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {tab === "structures" && (
              <div>
                {/* Filter bar */}
                <div className="flex items-center gap-1 px-2 py-1.5 border-b border-border overflow-x-auto flex-nowrap">
                  <Filter className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                  {FILTER_TYPES.map(ft => (
                    <button
                      key={ft.key}
                      onClick={() => setStructureFilter(ft.key)}
                      className={cn(
                        "px-1.5 py-0.5 text-[8px] font-semibold rounded whitespace-nowrap transition-colors flex-shrink-0",
                        structureFilter === ft.key
                          ? "bg-primary/20 text-primary border border-primary/30"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent border border-transparent"
                      )}
                    >
                      {ft.label}
                    </button>
                  ))}
                  {loadingPois && <Loader2 className="w-3 h-3 text-muted-foreground animate-spin flex-shrink-0 ml-auto" />}
                </div>

                <div className="divide-y divide-border">
                  {nearbyStructures.length === 0 ? (
                    <EmptyState icon={Building2} label={`Aucune structure dans ${radius} km`} />
                  ) : nearbyStructures.map((s, i) => {
                    const isSelected = selectedItemId === `struct-${s.id}`;
                    const isDB = s.source === "db";
                    const StructIcon = STRUCTURE_TYPE_ICONS[s.type] || Building2;
                    const iconColor = STRUCTURE_TYPE_COLORS[s.type] || "text-success";
                    return (
                      <div key={s.id} className="animate-fade-in" style={{ animationDelay: `${i * 40}ms` }}>
                        <button
                          onClick={() => {
                            setSelectedItemId(isSelected ? null : `struct-${s.id}`);
                            if (target && !isSelected) {
                              onRouteRequest?.(target.lat, target.lng, s.lat, s.lng, s.name);
                            }
                            if (isDB) onSelectStructure?.(s.id);
                          }}
                          className={cn(
                            "w-full grid grid-cols-[16px_20px_1fr_auto_60px_auto] items-center gap-2 px-3 py-2 hover:bg-accent/50 transition-colors text-left",
                            isSelected && "bg-success/10 border-l-2 border-success"
                          )}
                        >
                          <span className="text-[9px] font-mono font-bold text-warning/80 text-center">#{i + 1}</span>
                          <StructIcon className={cn("w-3.5 h-3.5", iconColor)} />
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-foreground truncate">
                              {(s as any).short_name || s.name}
                              {(s as any).short_name && <span className="text-[9px] text-muted-foreground font-normal ml-1">{s.name}</span>}
                            </div>
                            <div className="text-[9px] text-muted-foreground truncate flex items-center gap-1">
                              <span className={cn(
                                "px-1 py-px rounded text-[7px] font-bold uppercase tracking-wider",
                                isDB ? "bg-success/15 text-success" : "bg-primary/15 text-primary"
                              )}>
                                {isDB ? "BD" : "Map"}
                              </span>
                              {structureTypeLabels[s.type] || s.type} {s.phone ? `· ${s.phone}` : ""}
                            </div>
                          </div>
                          {(s as any).availableBeds !== undefined && (
                            <div className="text-[9px] text-success font-mono font-bold whitespace-nowrap flex items-center gap-0.5">
                              <BedDouble className="w-2.5 h-2.5" /> {(s as any).availableBeds}
                            </div>
                          )}
                          <div className="text-right min-w-[70px]">
                            <div className="text-[10px] font-mono font-semibold text-foreground flex items-center justify-end gap-1">
                              <Car className="w-2.5 h-2.5 text-muted-foreground" /> {s.distance.toFixed(1)} km
                            </div>
                            <div className="text-[9px] text-muted-foreground">~{s.eta} min</div>
                            {walkingDistances.has(`struct-${s.id}`) && (
                              <div className="text-[9px] text-muted-foreground/70 flex items-center justify-end gap-1 mt-0.5">
                                <Footprints className="w-2 h-2" /> {walkingDistances.get(`struct-${s.id}`)!.distance.toFixed(1)} km · {walkingDistances.get(`struct-${s.id}`)!.eta} min
                              </div>
                            )}
                          </div>
                          <Route className={cn("w-3 h-3", isSelected ? "text-success" : "text-muted-foreground/40")} />
                        </button>
                        {isSelected && (
                          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-accent/30 border-t border-border animate-fade-in">
                            {isDB && (
                              <button
                                onClick={(e) => { e.stopPropagation(); onNavigateModule?.("structures", s.id); }}
                                className="px-2 py-0.5 text-[8px] font-bold uppercase bg-success/20 text-success rounded hover:bg-success/30 flex items-center gap-1"
                              >
                                <Eye className="w-2.5 h-2.5" /> Fiche
                              </button>
                            )}
                            {s.phone && (
                              <button
                                onClick={(e) => { e.stopPropagation(); }}
                                className="px-2 py-0.5 text-[8px] font-bold uppercase bg-accent text-foreground rounded hover:bg-accent/80 flex items-center gap-1"
                              >
                                <Phone className="w-2.5 h-2.5" /> Appeler
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === "volontaires" && (
              <div className="divide-y divide-border">
                {nearbyVolunteers.length === 0 ? (
                  <EmptyState icon={Users} label={`Aucun volontaire actif dans ${radius} km`} />
                ) : nearbyVolunteers.map((v, i) => (
                  <div
                    key={v.id}
                    className="grid grid-cols-[20px_1fr_auto_60px] items-center gap-2 px-3 py-2 hover:bg-accent/50 transition-colors animate-fade-in"
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <Users className="w-3.5 h-3.5 text-primary" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-foreground truncate">{v.firstName} {v.lastName}</div>
                      <div className="text-[9px] text-muted-foreground truncate">{v.role} {v.phone ? `· ${v.phone}` : ""}</div>
                    </div>
                    {v.battery !== null && (
                      <div className="text-[9px] text-muted-foreground font-mono whitespace-nowrap flex items-center gap-0.5">
                        <Battery className="w-2.5 h-2.5" />{v.battery}%
                      </div>
                    )}
                    <div className="text-right">
                      <div className="text-[10px] font-mono font-semibold text-foreground">{v.distance.toFixed(1)} km</div>
                      <div className="text-[9px] text-muted-foreground">~{v.eta} min</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === "réseau" && (
              <div className="p-3 space-y-2">
                {networkStats && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Signal className="w-4 h-4" style={{ color: networkStats.dominantColor }} />
                      <div>
                        <div className="text-[11px] font-bold text-foreground">{networkStats.dominantOperator} · {networkStats.dominantRadio}</div>
                        <div className="text-[9px] text-muted-foreground">Réseau dominant estimé</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[9px]">
                      <div className="bg-accent/50 rounded p-1.5 text-center">
                        <div className="font-bold text-foreground text-sm">{networkStats.towersIn500m}</div>
                        <div className="text-muted-foreground">≤500m</div>
                      </div>
                      <div className="bg-accent/50 rounded p-1.5 text-center">
                        <div className="font-bold text-foreground text-sm">{networkStats.towersIn1km}</div>
                        <div className="text-muted-foreground">≤1km</div>
                      </div>
                      <div className="bg-accent/50 rounded p-1.5 text-center">
                        <div className="font-bold text-foreground text-sm">{networkStats.towersIn2km}</div>
                        <div className="text-muted-foreground">≤2km</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[9px] px-1">
                      <span className="text-muted-foreground">Précision Cell-ID</span>
                      <span className={cn("font-bold", networkStats.locationReliability === "haute" ? "text-success" : networkStats.locationReliability === "moyenne" ? "text-warning" : "text-destructive")}>
                        ±{networkStats.estimatedPrecisionM}m · {networkStats.reliabilityLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[9px] px-1">
                      <span className="text-muted-foreground">Signal</span>
                      <span className="font-bold" style={{ color: networkStats.bestSignalColor }}>{networkStats.bestSignalLabel}</span>
                    </div>
                    {networkStats.operatorShares.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-border/50">
                        <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold">Répartition opérateurs</div>
                        {networkStats.operatorShares.map(o => (
                          <div key={o.name} className="flex items-center gap-2 text-[9px]">
                            <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: o.color }} />
                            <span className="text-foreground font-medium flex-1">{o.name}</span>
                            <span className="text-muted-foreground font-mono">{o.radios.join("/")}</span>
                            <span className="font-bold text-foreground">{o.pct}%</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {!networkStats && (
                  <EmptyState icon={Signal} label="Aucune donnée réseau disponible" />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Resize handle visual indicator (SE corner) */}
      {!collapsed && (
        <div
          className="absolute bottom-0 right-0 w-5 h-5 flex items-center justify-center text-muted-foreground/50 hover:text-muted-foreground pointer-events-none"
        >
          <GripVertical className="w-3 h-3 rotate-[-45deg]" />
        </div>
      )}
    </div>
  );
}

function EmptyState({ icon: Icon, label }: { icon: typeof Radio; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-6 gap-2 text-muted-foreground">
      <Icon className="w-5 h-5 opacity-40" />
      <span className="text-[10px]">{label}</span>
    </div>
  );
}
