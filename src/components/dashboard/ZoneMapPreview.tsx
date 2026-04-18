/**
 * ZoneMapPreview — Carte Mapbox pour la configuration des zones
 * Affiche les polygones des 24 communes de Kinshasa avec coloration par zone
 * Dark mode: remplissage jaune lumineux + animation pulse sur bordures
 */

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import sectorsData from "@/data/kinshasa-sectors.json";
import type { OperationalZone } from "@/hooks/useZones";
import { useTheme } from "@/contexts/ThemeContext";
import { getMapboxAccessToken } from "@/config/mapbox";

export interface CommuneHealthInfo {
  commune_name: string;
  zone_sante_name: string;
  nb_aires_sante: number;
  nb_villages_avenues: number;
  population: number;
  nb_ess: number;
}

interface ZoneMapPreviewProps {
  zones: OperationalZone[];
  selectedZone: OperationalZone | null;
  onCommuneClick?: (communeName: string) => void;
  healthData?: CommuneHealthInfo[];
}

const MAPBOX_TOKEN = getMapboxAccessToken();
const DARK_STYLE = "mapbox://styles/shakadeum/cmn9lhztg004f01qxb2rm4ban";
const LIGHT_STYLE = "mapbox://styles/mapbox/light-v11";
const FALLBACK_DARK = "mapbox://styles/mapbox/dark-v11";
const GLYPHS_URL = "mapbox://fonts/mapbox/{fontstack}/{range}.pbf";

// Dark mode highlight colors
const DARK_FILL_SELECTED = "#FBBF24";    // amber-400
const DARK_FILL_OTHER = "#F59E0B";       // amber-500
const DARK_OUTLINE_SELECTED = "#FDE68A"; // amber-200

function addLayers(m: mapboxgl.Map, isDark: boolean) {
  if (!m.getSource("kinshasa-sectors")) {
    m.addSource("kinshasa-sectors", { type: "geojson", data: sectorsData as any });
  }
  if (!m.getLayer("sectors-fill")) {
    m.addLayer({
      id: "sectors-fill",
      type: "fill",
      source: "kinshasa-sectors",
      paint: {
        "fill-color": "transparent",
        "fill-opacity": 0.15,
        "fill-color-transition": { duration: 400 },
        "fill-opacity-transition": { duration: 400 },
      },
    });
  }
  if (!m.getLayer("sectors-outline")) {
    m.addLayer({
      id: "sectors-outline",
      type: "line",
      source: "kinshasa-sectors",
      paint: {
        "line-color": isDark ? "hsl(215, 80%, 60%)" : "hsl(215, 80%, 45%)",
        "line-width": 1.5,
        "line-opacity": 0.6,
        "line-opacity-transition": { duration: 300 },
        "line-width-transition": { duration: 300 },
        "line-color-transition": { duration: 300 },
      },
    });
  }
  if (!m.getLayer("sectors-labels")) {
    m.addLayer({
      id: "sectors-labels",
      type: "symbol",
      source: "kinshasa-sectors",
      layout: {
        "text-field": ["get", "name"],
        "text-size": 11,
        "text-anchor": "center",
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": isDark ? "hsl(0, 0%, 80%)" : "hsl(0, 0%, 30%)",
        "text-halo-color": isDark ? "hsl(0, 0%, 10%)" : "hsl(0, 0%, 100%)",
        "text-halo-width": 1.5,
      },
    });
  }
}

/** Compute bounding box of communes from GeoJSON */
function getCommunesBBox(communes: string[]): mapboxgl.LngLatBoundsLike | null {
  if (!communes.length) return null;
  const set = new Set(communes);
  let minLng = 180, maxLng = -180, minLat = 90, maxLat = -90;
  let found = false;
  (sectorsData as any).features.forEach((f: any) => {
    if (!set.has(f.properties.name)) return;
    found = true;
    const coords = f.geometry.type === "MultiPolygon"
      ? f.geometry.coordinates.flat(2)
      : f.geometry.coordinates.flat(1);
    coords.forEach(([lng, lat]: [number, number]) => {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    });
  });
  if (!found) return null;
  return [[minLng, minLat], [maxLng, maxLat]];
}

export function ZoneMapPreview({ zones, selectedZone, onCommuneClick, healthData = [] }: ZoneMapPreviewProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const popup = useRef<mapboxgl.Popup | null>(null);
  const pulseInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const { isDark } = useTheme();
  const [loaded, setLoaded] = useState(false);
  const loadedRef = useRef(false);

  const healthMap = useMemo(() => {
    const m = new Map<string, CommuneHealthInfo>();
    healthData.forEach(h => m.set(h.commune_name, h));
    return m;
  }, [healthData]);

  const markLoaded = useCallback(() => {
    if (!loadedRef.current) {
      loadedRef.current = true;
      setLoaded(true);
    }
  }, []);

  // Initialize map
  useEffect(() => {
    if (!mapContainer.current) return;

    if (map.current) {
      map.current.remove();
      map.current = null;
    }
    loadedRef.current = false;
    setLoaded(false);

    mapboxgl.accessToken = MAPBOX_TOKEN;

    const style = isDark ? DARK_STYLE : LIGHT_STYLE;
    let retried = false;

    const m = new mapboxgl.Map({
      container: mapContainer.current,
      style,
      center: [15.3, -4.35],
      zoom: 10.5,
      attributionControl: false,
      failIfMajorPerformanceCaveat: false,
    });

    m.on("styledata", () => {
      const s = m.getStyle();
      if (s && !s.glyphs) {
        s.glyphs = GLYPHS_URL;
        m.setStyle(s, { diff: true } as any);
      }
    });

    m.on("error", (e) => {
      console.warn("ZoneMap error:", e.error?.message || e);
      if (!retried && !loadedRef.current) {
        retried = true;
        mapboxgl.accessToken = MAPBOX_TOKEN;
        m.setStyle(isDark ? FALLBACK_DARK : LIGHT_STYLE);
      }
    });

    const timeout = setTimeout(() => markLoaded(), 8000);

    m.on("load", () => {
      clearTimeout(timeout);
      try {
        addLayers(m, isDark);
      } catch (err) {
        console.warn("ZoneMap: error adding layers", err);
      }

      m.on("click", "sectors-fill", (e) => {
        if (e.features?.[0]?.properties?.name && onCommuneClick) {
          onCommuneClick(e.features[0].properties.name);
        }
      });
      m.on("mouseenter", "sectors-fill", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "sectors-fill", () => {
        m.getCanvas().style.cursor = "";
        popup.current?.remove();
      });

      // Hover popup with health data
      m.on("mousemove", "sectors-fill", (e) => {
        if (!e.features?.[0]) return;
        const name = e.features[0].properties?.name;
        if (!name) return;
        const health = healthMap.get(name);
        
        let html = `<div style="font-family:'IBM Plex Sans',sans-serif;padding:4px 0;">
          <div style="font-weight:600;font-size:13px;margin-bottom:4px;">${name}</div>`;
        if (health) {
          html += `<div style="font-size:11px;color:#9CA3AF;margin-bottom:2px;">${health.zone_sante_name}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 12px;font-size:11px;margin-top:4px;">
            <span style="color:#FBBF24;">👥 ${health.population.toLocaleString("fr-FR")}</span>
            <span style="color:#60A5FA;">${health.nb_aires_sante} AS</span>
            <span style="color:#34D399;">${health.nb_ess} ESS</span>
            <span style="color:#A78BFA;">${health.nb_villages_avenues} avenues</span>
          </div>`;
        }
        html += `</div>`;

        if (!popup.current) {
          popup.current = new mapboxgl.Popup({
            closeButton: false,
            closeOnClick: false,
            maxWidth: "220px",
            className: "zone-health-popup",
          });
        }
        popup.current.setLngLat(e.lngLat).setHTML(html).addTo(m);
      });

      markLoaded();
    });

    map.current = m;

    return () => {
      clearTimeout(timeout);
      popup.current?.remove();
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDark]);

  // Update fill colors when zones or selection changes
  const updateColors = useCallback(() => {
    const m = map.current;
    if (!m || !m.isStyleLoaded() || !m.getLayer("sectors-fill")) return;

    // Guard: if no zones, reset to defaults
    if (zones.length === 0) {
      m.setPaintProperty("sectors-fill", "fill-color", "transparent");
      m.setPaintProperty("sectors-fill", "fill-opacity", 0.05);
      m.setPaintProperty("sectors-outline", "line-color", isDark ? "hsl(215, 80%, 60%)" : "hsl(215, 80%, 45%)");
      m.setPaintProperty("sectors-outline", "line-width", 1.5);
      return;
    }

    const matchExpr: any[] = ["match", ["get", "name"]];
    const opacityExpr: any[] = ["match", ["get", "name"]];
    const outlineColorExpr: any[] = ["match", ["get", "name"]];
    const outlineWidthExpr: any[] = ["match", ["get", "name"]];

    zones.forEach(zone => {
      const isSelected = selectedZone?.id === zone.id;
      zone.communes.forEach(commune => {
        if (isDark && isSelected) {
          matchExpr.push(commune, DARK_FILL_SELECTED);
          opacityExpr.push(commune, 0.45);
          outlineColorExpr.push(commune, DARK_OUTLINE_SELECTED);
          outlineWidthExpr.push(commune, 3.5);
        } else if (isDark) {
          matchExpr.push(commune, DARK_FILL_OTHER);
          opacityExpr.push(commune, 0.18);
          outlineColorExpr.push(commune, zone.color || "#F59E0B");
          outlineWidthExpr.push(commune, 1.5);
        } else if (isSelected) {
          matchExpr.push(commune, zone.color || "#3B82F6");
          opacityExpr.push(commune, 0.4);
          outlineColorExpr.push(commune, zone.color || "#3B82F6");
          outlineWidthExpr.push(commune, 3);
        } else {
          matchExpr.push(commune, zone.color || "#3B82F6");
          opacityExpr.push(commune, 0.12);
          outlineColorExpr.push(commune, "hsl(215, 80%, 45%)");
          outlineWidthExpr.push(commune, 1.5);
        }
      });
    });

    matchExpr.push("transparent");
    opacityExpr.push(0.05);
    outlineColorExpr.push(isDark ? "hsl(215, 80%, 60%)" : "hsl(215, 80%, 45%)");
    outlineWidthExpr.push(1.5);

    m.setPaintProperty("sectors-fill", "fill-color", matchExpr as any);
    m.setPaintProperty("sectors-fill", "fill-opacity", opacityExpr as any);
    m.setPaintProperty("sectors-outline", "line-color", outlineColorExpr as any);
    m.setPaintProperty("sectors-outline", "line-width", outlineWidthExpr as any);
  }, [zones, selectedZone, isDark]);

  // Pulse animation on selected zone borders
  useEffect(() => {
    if (pulseInterval.current) {
      clearInterval(pulseInterval.current);
      pulseInterval.current = null;
    }

    if (!loaded || !selectedZone || !map.current) return;

    let high = true;
    pulseInterval.current = setInterval(() => {
      const m = map.current;
      if (!m || !m.isStyleLoaded() || !m.getLayer("sectors-outline")) return;
      
      const opExpr: any[] = ["match", ["get", "name"]];
      (selectedZone.communes || []).forEach(c => {
        opExpr.push(c, high ? 1.0 : 0.5);
      });
      opExpr.push(0.6);
      m.setPaintProperty("sectors-outline", "line-opacity", opExpr as any);
      high = !high;
    }, 1200);

    return () => {
      if (pulseInterval.current) clearInterval(pulseInterval.current);
      // Reset line-opacity to uniform default
      const m = map.current;
      if (m && m.isStyleLoaded() && m.getLayer("sectors-outline")) {
        m.setPaintProperty("sectors-outline", "line-opacity", 0.6);
      }
    };
  }, [loaded, selectedZone]);

  // FlyTo when selected zone changes, reset zoom when deselected
  useEffect(() => {
    if (!loaded || !map.current) return;
    if (!selectedZone || !selectedZone.communes?.length) {
      // Reset to Kinshasa overview
      map.current.flyTo({ center: [15.3, -4.35], zoom: 10.5, duration: 800 });
      return;
    }
    const bbox = getCommunesBBox(selectedZone.communes);
    if (bbox) {
      map.current.fitBounds(bbox, { padding: 60, duration: 800, maxZoom: 13 });
    }
  }, [loaded, selectedZone?.id, selectedZone?.communes]);

  useEffect(() => {
    if (loaded) updateColors();
  }, [zones, selectedZone, loaded, updateColors, isDark]);

  return (
    <div className="relative w-full h-full rounded-lg overflow-hidden border border-border" style={{ minHeight: 400 }}>
      <div ref={mapContainer} className="w-full h-full" style={{ minHeight: 400 }} />
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/50">
          <div className="text-sm text-muted-foreground animate-pulse">Chargement de la carte...</div>
        </div>
      )}
      {/* Popup styling */}
      <style>{`
        .zone-health-popup .mapboxgl-popup-content {
          background: hsl(var(--card));
          color: hsl(var(--foreground));
          border: 1px solid hsl(var(--border));
          border-radius: 8px;
          padding: 8px 12px;
          box-shadow: 0 8px 24px -4px rgba(0,0,0,0.4);
        }
        .zone-health-popup .mapboxgl-popup-tip {
          border-top-color: hsl(var(--card));
        }
      `}</style>
    </div>
  );
}
