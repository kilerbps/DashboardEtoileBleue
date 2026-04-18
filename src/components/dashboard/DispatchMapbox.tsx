/**
 * DispatchMapbox — Carte de commandement avec routing, trafic, multi-unités
 * Features: congestion visuelle, routes cliquables, tous les marqueurs d'unités
 */

import { useRef, useEffect, useState, useCallback } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useTheme } from "@/contexts/ThemeContext";
import { Clock, Route, Navigation, Activity } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { getMapboxAccessToken } from "@/config/mapbox";

const MAPBOX_TOKEN = getMapboxAccessToken();
const DARK_STYLE = "mapbox://styles/shakadeum/cmn9lhztg004f01qxb2rm4ban";
const LIGHT_STYLE = "mapbox://styles/mapbox/light-v11";
const DARK_FALLBACK = "mapbox://styles/mapbox/dark-v11";

/** Couleurs par type d'unité — alignées sur le design system */
const UNIT_TYPE_COLORS: Record<string, string> = {
  police: "hsl(214, 84%, 56%)",
  pompier: "hsl(0, 84%, 60%)",
  medical: "hsl(142, 71%, 45%)",
};

/** Couleurs de congestion trafic */
const CONGESTION_COLORS: Record<string, string> = {
  low: "hsl(142, 71%, 45%)",
  moderate: "hsl(38, 92%, 50%)",
  heavy: "hsl(0, 84%, 60%)",
  severe: "hsl(0, 84%, 40%)",
  unknown: "hsl(214, 84%, 56%)",
};

export interface RouteInfo {
  duration: number;
  distance: number;
  geometry: GeoJSON.LineString;
  congestion?: string[];
}

export interface MapUnit {
  id: string;
  lat: number;
  lng: number;
  callsign: string;
  type: string;
}

interface DispatchMapboxProps {
  sosLat: number;
  sosLng: number;
  unitLat?: number;
  unitLng?: number;
  unitCallsign?: string;
  selectedUnitId?: string;
  allUnits?: MapUnit[];
  className?: string;
  onRoutesReady?: (routes: RouteInfo[]) => void;
  onRouteSelected?: (route: RouteInfo, index: number) => void;
  onUnitClick?: (unitId: string) => void;
}

export function DispatchMapbox({
  sosLat, sosLng, unitLat, unitLng, unitCallsign, selectedUnitId,
  allUnits = [], className = "",
  onRoutesReady, onRouteSelected, onUnitClick,
}: DispatchMapboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const animFrameRef = useRef<number>(0);
  const { isDark } = useTheme();
  const isDarkRef = useRef(isDark);
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const initialMountRef = useRef(true);
  const unitMarkersRef = useRef<mapboxgl.Marker[]>([]);

  isDarkRef.current = isDark;

  // ── Fetch routes with congestion ──
  const fetchRoutes = useCallback(async (uLat: number, uLng: number) => {
    setLoading(true);
    try {
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${uLng},${uLat};${sosLng},${sosLat}?alternatives=true&geometries=geojson&overview=full&annotations=congestion&access_token=${MAPBOX_TOKEN}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.routes?.length > 0) {
        const parsed: RouteInfo[] = data.routes.map((r: any) => ({
          duration: r.duration,
          distance: r.distance,
          geometry: r.geometry,
          congestion: r.legs?.[0]?.annotation?.congestion || [],
        }));
        setRoutes(parsed);
        setSelectedRouteIdx(0);
        onRoutesReady?.(parsed);
      } else {
        setRoutes([]);
        onRoutesReady?.([]);
      }
    } catch {
      setRoutes([]);
      onRoutesReady?.([]);
    } finally {
      setLoading(false);
    }
  }, [sosLat, sosLng, onRoutesReady]);

  // ── SOS marker helper ──
  const addSosMarker = (map: mapboxgl.Map) => {
    document.querySelectorAll(".dispatch-sos-marker").forEach(el => el.remove());
    const sosEl = document.createElement("div");
    sosEl.className = "dispatch-sos-marker";
    sosEl.innerHTML = `
      <div class="dispatch-sos-core"><span>SOS</span></div>
      <div class="dispatch-sos-ring dispatch-sos-ring-1"></div>
      <div class="dispatch-sos-ring dispatch-sos-ring-2"></div>
    `;
    new mapboxgl.Marker({ element: sosEl, anchor: "center" })
      .setLngLat([sosLng, sosLat])
      .addTo(map);
  };

  // ── Init map once ──
  useEffect(() => {
    if (!containerRef.current) return;
    mapboxgl.accessToken = MAPBOX_TOKEN;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: isDarkRef.current ? DARK_STYLE : LIGHT_STYLE,
      center: [sosLng, sosLat],
      zoom: 13,
      attributionControl: false,
    });
    map.on("error", (e) => {
      if (e?.error?.message?.includes("style")) map.setStyle(DARK_FALLBACK);
    });
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
    map.on("load", () => { addSosMarker(map); setMapReady(true); });
    mapRef.current = map;
    return () => { cancelAnimationFrame(animFrameRef.current); map.remove(); mapRef.current = null; setMapReady(false); };
  }, [sosLat, sosLng]);

  // ── Theme switch ──
  useEffect(() => {
    if (initialMountRef.current) { initialMountRef.current = false; return; }
    const map = mapRef.current;
    if (!map) return;
    setMapReady(false);
    const onLoad = () => { addSosMarker(map); setMapReady(true); };
    map.once("style.load", onLoad);
    map.setStyle(isDark ? DARK_STYLE : LIGHT_STYLE);
    return () => { map.off("style.load", onLoad); };
  }, [isDark]);

  // ── Fetch routes when unit changes ──
  useEffect(() => {
    if (unitLat != null && unitLng != null) fetchRoutes(unitLat, unitLng);
    else { setRoutes([]); onRoutesReady?.([]); }
  }, [unitLat, unitLng, fetchRoutes]);

  // ── Handle route selection ──
  const handleSelectRoute = useCallback((idx: number) => {
    if (idx === selectedRouteIdx || idx >= routes.length) return;
    setSelectedRouteIdx(idx);
    onRouteSelected?.(routes[idx], idx);
  }, [selectedRouteIdx, routes, onRouteSelected]);

  // ── Draw all units markers ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clean previous
    unitMarkersRef.current.forEach(m => m.remove());
    unitMarkersRef.current = [];

    allUnits.forEach(u => {
      if (!u.lat || !u.lng) return;
      const isSelected = u.id === selectedUnitId;
      const color = UNIT_TYPE_COLORS[u.type] || "hsl(214, 84%, 56%)";
      const el = document.createElement("div");
      el.className = "dispatch-all-unit-marker";
      el.style.cssText = `
        width: ${isSelected ? 28 : 18}px;
        height: ${isSelected ? 28 : 18}px;
        border-radius: 50%;
        background: ${color};
        border: 2px solid white;
        cursor: pointer;
        display: flex; align-items: center; justify-content: center;
        font-size: ${isSelected ? 8 : 6}px;
        font-weight: 700; color: white;
        box-shadow: 0 2px 6px rgba(0,0,0,0.35);
        transition: all 0.2s;
        ${isSelected ? "animation: pulse 1.5s infinite;" : ""}
      `;
      el.textContent = u.callsign.slice(0, 3);
      el.title = u.callsign;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onUnitClick?.(u.id);
      });

      const marker = new mapboxgl.Marker({ element: el, anchor: "center" })
        .setLngLat([u.lng, u.lat])
        .addTo(map);
      unitMarkersRef.current.push(marker);
    });
  }, [allUnits, selectedUnitId, mapReady, onUnitClick]);

  // ── Draw routes + selected unit marker ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Track event listeners for cleanup
    const routeEventHandlers: Array<{ event: string; layer: string; handler: (...args: any[]) => void }> = [];

    const onReady = () => {
      // Clean layers/sources
      const layerIds = ["dispatch-route-main", "dispatch-route-main-dash"];
      for (let i = 0; i < 3; i++) layerIds.push(`dispatch-route-alt-${i}`);
      const srcIds = ["dispatch-route-main-src"];
      for (let i = 0; i < 3; i++) srcIds.push(`dispatch-route-alt-${i}-src`);
      // Also clean congestion segments
      for (let i = 0; i < 200; i++) {
        const lid = `dispatch-congestion-${i}`;
        if (map.getLayer(lid)) map.removeLayer(lid);
        const sid = `dispatch-congestion-${i}-src`;
        if (map.getSource(sid)) map.removeSource(sid);
      }
      layerIds.forEach(id => { if (map.getLayer(id)) map.removeLayer(id); });
      srcIds.forEach(id => { if (map.getSource(id)) map.removeSource(id); });

      document.querySelectorAll(".dispatch-unit-marker").forEach(el => el.remove());
      document.querySelectorAll(".dispatch-route-label").forEach(el => el.remove());
      cancelAnimationFrame(animFrameRef.current);

      if (!unitLat || !unitLng || routes.length === 0) return;

      // Unit marker for selected
      const unitEl = document.createElement("div");
      unitEl.className = "dispatch-unit-marker";
      unitEl.innerHTML = `<div class="dispatch-unit-dot"><span>${unitCallsign?.slice(0, 3) || "●"}</span></div>`;
      new mapboxgl.Marker({ element: unitEl, anchor: "center" }).setLngLat([unitLng, unitLat]).addTo(map);

      // Draw all routes — reorder so selected is on top
      routes.forEach((route, originalIdx) => {
        const isSelected = originalIdx === selectedRouteIdx;
        if (isSelected) return; // draw selected last

        const srcId = `dispatch-route-alt-${originalIdx}-src`;
        const layerId = `dispatch-route-alt-${originalIdx}`;
        map.addSource(srcId, {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: route.geometry },
        });
        map.addLayer({
          id: layerId,
          type: "line",
          source: srcId,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": isDark ? "hsla(0,0%,60%,0.35)" : "hsla(0,0%,40%,0.3)",
            "line-width": 5,
            "line-dasharray": [2, 4],
          },
        });

        // Click handler for alternative route (tracked for cleanup)
        const clickHandler = () => handleSelectRoute(originalIdx);
        const enterHandler = () => { map.getCanvas().style.cursor = "pointer"; };
        const leaveHandler = () => { map.getCanvas().style.cursor = ""; };
        map.on("click", layerId, clickHandler);
        map.on("mouseenter", layerId, enterHandler);
        map.on("mouseleave", layerId, leaveHandler);
        routeEventHandlers.push(
          { event: "click", layer: layerId, handler: clickHandler },
          { event: "mouseenter", layer: layerId, handler: enterHandler },
          { event: "mouseleave", layer: layerId, handler: leaveHandler },
        );

        // Label at midpoint showing +X min
        const coords = route.geometry.coordinates;
        const mid = coords[Math.floor(coords.length / 2)];
        if (mid) {
          const diff = Math.ceil((route.duration - routes[selectedRouteIdx].duration) / 60);
          if (diff > 0) {
            const labelEl = document.createElement("div");
            labelEl.className = "dispatch-route-label";
            labelEl.style.cssText = `
              background: hsl(var(--card)); border: 1px solid hsl(var(--border));
              padding: 1px 5px; font-size: 9px; font-weight: 600;
              color: hsl(var(--muted-foreground)); border-radius: 3px;
              cursor: pointer; pointer-events: auto;
            `;
            labelEl.textContent = `+${diff} min`;
            labelEl.addEventListener("click", () => handleSelectRoute(originalIdx));
            new mapboxgl.Marker({ element: labelEl, anchor: "center" }).setLngLat(mid as [number, number]).addTo(map);
          }
        }
      });

      // Draw selected route with congestion coloring
      const mainRoute = routes[selectedRouteIdx];
      const congestion = mainRoute.congestion || [];

      if (congestion.length > 1) {
        // Draw colored segments for congestion
        const coords = mainRoute.geometry.coordinates;
        const segmentSize = Math.max(1, Math.floor(coords.length / congestion.length));
        // Group consecutive same-congestion segments
        let segIdx = 0;
        for (let i = 0; i < congestion.length; i++) {
          const start = i * segmentSize;
          const end = Math.min((i + 1) * segmentSize + 1, coords.length);
          if (start >= coords.length) break;
          const segCoords = coords.slice(start, end);
          if (segCoords.length < 2) continue;
          const level = congestion[i] || "unknown";
          const color = CONGESTION_COLORS[level] || CONGESTION_COLORS.unknown;
          const sid = `dispatch-congestion-${segIdx}-src`;
          const lid = `dispatch-congestion-${segIdx}`;
          map.addSource(sid, {
            type: "geojson",
            data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: segCoords } },
          });
          map.addLayer({
            id: lid, type: "line", source: sid,
            layout: { "line-join": "round", "line-cap": "round" },
            paint: { "line-color": color, "line-width": 5, "line-opacity": 0.85 },
          });
          segIdx++;
        }
      } else {
        // Fallback: single color route
        map.addSource("dispatch-route-main-src", {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: mainRoute.geometry },
        });
        map.addLayer({
          id: "dispatch-route-main", type: "line", source: "dispatch-route-main-src",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "hsl(214, 84%, 56%)", "line-width": 5, "line-opacity": 0.7 },
        });
      }

      // Ant-trail overlay on selected route
      if (!map.getSource("dispatch-route-main-src")) {
        map.addSource("dispatch-route-main-src", {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: mainRoute.geometry },
        });
      }
      if (!map.getLayer("dispatch-route-main-dash")) {
        map.addLayer({
          id: "dispatch-route-main-dash", type: "line", source: "dispatch-route-main-src",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "hsl(214, 84%, 66%)", "line-width": 3, "line-dasharray": [0, 4, 3] },
        });
      }

      let dashPhase = 0;
      const animateDash = () => {
        dashPhase = (dashPhase + 1) % 100;
        const t = dashPhase / 100;
        const offset = t * 7;
        if (map.getLayer("dispatch-route-main-dash")) {
          map.setPaintProperty("dispatch-route-main-dash", "line-dasharray", [offset, 4, 3, 0]);
        }
        animFrameRef.current = requestAnimationFrame(animateDash);
      };
      animFrameRef.current = requestAnimationFrame(animateDash);

      // Fit bounds
      const bounds = new mapboxgl.LngLatBounds();
      bounds.extend([sosLng, sosLat]);
      bounds.extend([unitLng, unitLat]);
      mainRoute.geometry.coordinates.forEach((c: any) => bounds.extend(c as [number, number]));
      map.fitBounds(bounds, { padding: 60, duration: 1200 });
    };

    if (map.isStyleLoaded()) onReady();
    else map.once("style.load", onReady);

    return () => {
      // Cleanup route event listeners to prevent memory leaks
      routeEventHandlers.forEach(({ event, layer, handler }) => {
        try { map.off(event as any, layer, handler); } catch { /* */ }
      });
    };
  }, [routes, selectedRouteIdx, unitLat, unitLng, unitCallsign, isDark, sosLat, sosLng, mapReady, handleSelectRoute]);

  const selected = routes[selectedRouteIdx];

  // Compute congestion summary for the selected route
  const congestionSummary = selected?.congestion?.length
    ? (() => {
        const total = selected.congestion!.length;
        const heavy = selected.congestion!.filter(c => c === "heavy" || c === "severe").length;
        const moderate = selected.congestion!.filter(c => c === "moderate").length;
        const pctHeavy = Math.round((heavy / total) * 100);
        const pctModerate = Math.round((moderate / total) * 100);
        return { pctHeavy, pctModerate, pctFluide: 100 - pctHeavy - pctModerate };
      })()
    : null;

  return (
    <div className={`relative w-full ${className}`} style={{ minHeight: 200 }}>
      <div ref={containerRef} className="absolute inset-0" />

      {!mapReady && <Skeleton className="absolute inset-0 rounded-none z-10" />}

      {/* Route info overlay */}
      {selected && !loading && (
        <div className="absolute bottom-3 left-3 z-20 dispatch-route-overlay">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-primary" />
              <div>
                <div className="text-xs font-bold text-foreground">{Math.ceil(selected.duration / 60)} min</div>
                <div className="text-[8px] text-muted-foreground uppercase tracking-wider">ETA trafic</div>
              </div>
            </div>
            <div className="w-px h-6 bg-border" />
            <div className="flex items-center gap-1.5">
              <Route className="w-3.5 h-3.5 text-primary" />
              <div>
                <div className="text-xs font-bold text-foreground">{(selected.distance / 1000).toFixed(1)} km</div>
                <div className="text-[8px] text-muted-foreground uppercase tracking-wider">Distance</div>
              </div>
            </div>
            {routes.length > 1 && (
              <>
                <div className="w-px h-6 bg-border" />
                <div className="flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-muted-foreground" />
                  <div>
                    <div className="text-xs font-bold text-foreground">{routes.length}</div>
                    <div className="text-[8px] text-muted-foreground uppercase tracking-wider">Routes</div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Traffic legend */}
          {congestionSummary && (
            <div className="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-border">
              <Activity className="w-3 h-3 text-muted-foreground" />
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-0.5 text-[8px]">
                  <span className="w-2 h-2 rounded-full" style={{ background: CONGESTION_COLORS.low }} />
                  <span className="text-muted-foreground">{congestionSummary.pctFluide}%</span>
                </span>
                <span className="flex items-center gap-0.5 text-[8px]">
                  <span className="w-2 h-2 rounded-full" style={{ background: CONGESTION_COLORS.moderate }} />
                  <span className="text-muted-foreground">{congestionSummary.pctModerate}%</span>
                </span>
                <span className="flex items-center gap-0.5 text-[8px]">
                  <span className="w-2 h-2 rounded-full" style={{ background: CONGESTION_COLORS.heavy }} />
                  <span className="text-muted-foreground">{congestionSummary.pctHeavy}%</span>
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center z-20 bg-background/40 backdrop-blur-sm">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <div className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            Calcul d'itinéraire…
          </div>
        </div>
      )}

      {unitCallsign && !loading && selected && (
        <div className="absolute top-3 right-14 z-20 dispatch-route-overlay">
          <div className="text-[9px] text-muted-foreground uppercase tracking-wider font-semibold">{unitCallsign}</div>
          <div className="text-[10px] text-foreground font-medium">
            → SOS en <span className="text-primary font-bold">{Math.ceil(selected.duration / 60)} min</span>
          </div>
        </div>
      )}
    </div>
  );
}
