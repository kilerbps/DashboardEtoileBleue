/**
 * MiniMapbox — Carte contextuelle interactive pour panneaux latéraux
 * Carte Mapbox GL animée : flyTo fluide à chaque changement de position/zoom.
 * Idéal pour suivre l'appelant en temps réel sur le panneau de détail d'urgence.
 */

import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useTheme } from "@/contexts/ThemeContext";
import { Skeleton } from "@/components/ui/skeleton";
import { getMapboxAccessToken } from "@/config/mapbox";

const MAPBOX_TOKEN = getMapboxAccessToken();
mapboxgl.accessToken = MAPBOX_TOKEN;

interface MiniMapboxProps {
  lat: number;
  lng: number;
  label?: string;
  markerColor?: string;
  zoom?: number;
  className?: string;
  showPulse?: boolean;
}

export function MiniMapbox({
  lat,
  lng,
  label,
  markerColor = "hsl(0, 72%, 51%)",
  zoom = 17,
  className = "",
  showPulse = false,
}: MiniMapboxProps) {
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markerRef = useRef<mapboxgl.Marker | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: isDark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11",
      center: [lng, lat],
      zoom: 13,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      interactive: true,
      cooperativeGestures: false,
    });

    map.on("load", () => {
      setLoaded(true);
      // Initial cinematic zoom-in for fluidity
      map.flyTo({
        center: [lng, lat],
        zoom,
        speed: 1.4,
        curve: 1.6,
        essential: true,
      });
    });

    // Pulsing marker (DOM element)
    const el = document.createElement("div");
    el.style.width = "16px";
    el.style.height = "16px";
    el.style.borderRadius = "50%";
    el.style.background = markerColor;
    el.style.border = "2px solid #fff";
    el.style.boxShadow = `0 0 0 0 ${markerColor}`;
    if (showPulse) {
      el.style.animation = "minimap-pulse 1.6s ease-out infinite";
    }
    markerRef.current = new mapboxgl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);

    mapRef.current = map;

    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // React to lat/lng/zoom changes — fluid flyTo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    markerRef.current?.setLngLat([lng, lat]);
    map.flyTo({
      center: [lng, lat],
      zoom,
      speed: 1.2,
      curve: 1.5,
      essential: true,
    });
  }, [lat, lng, zoom, loaded]);

  // React to theme change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(isDark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11");
  }, [isDark]);

  return (
    <div className={`relative w-full overflow-hidden ${className}`} style={{ minHeight: "80px" }}>
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />
      {!loaded && <Skeleton className="absolute inset-0 rounded-none" />}
      <style>{`
        @keyframes minimap-pulse {
          0%   { box-shadow: 0 0 0 0 ${markerColor}99; }
          70%  { box-shadow: 0 0 0 14px ${markerColor}00; }
          100% { box-shadow: 0 0 0 0 ${markerColor}00; }
        }
      `}</style>
    </div>
  );
}
