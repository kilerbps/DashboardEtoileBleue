/**
 * ============================================================================
 * radarMarkers — Modèle unifié de marqueurs pour le Radar d'Urgence
 * ============================================================================
 *
 * Définit les catégories, couleurs, formes et animations des marqueurs
 * affichés sur la carte (SVG simulée ou Google Maps).
 *
 * INTÉGRATION GOOGLE MAPS :
 * Utiliser `toGoogleMapsIcon(marker)` pour convertir un RadarMarker
 * en google.maps.Symbol compatible avec AdvancedMarkerElement.
 *
 * Exemple :
 *   const icon = toGoogleMapsIcon(marker);
 *   new google.maps.marker.AdvancedMarkerElement({ position, map, content: icon.element });
 *
 * CONNEXION BACKEND :
 * Les données brutes (units, sosCalls, structures) arrivent via WebSocket
 * ou REST. Ce module transforme ces données en un modèle visuel normalisé.
 * ============================================================================
 */

import type { Unit, SOSCall, Structure } from "@/types/models";

/* ── Catégories de marqueurs ── */
export type MarkerCategory = "police" | "pompier" | "medical" | "sos" | "structure";

/* ── États visuels ── */
export type MarkerState = "active" | "idle" | "alert" | "offline" | "selected";

/* ── Labels français pour les statuts d'unité ── */
export const UNIT_STATUS_LABELS: Record<string, string> = {
  available: "Disponible",
  dispatched: "Déployé",
  en_route: "En route",
  on_scene: "Sur zone",
  en_intervention: "En intervention",
  en_patrouille: "En patrouille",
  en_pause: "En pause",
  offline: "Hors ligne",
  hors_ligne: "Hors ligne",
};

/* ── Labels français pour les statuts de secouriste ── */
export const RESCUER_STATUS_LABELS: Record<string, string> = {
  active: "Actif",
  en_intervention: "En intervention",
  en_route: "En route",
  on_scene: "Sur zone",
  offline: "Hors ligne",
};

/* ── Labels français pour les priorités ── */
export const PRIORITY_LABELS: Record<string, string> = {
  critical: "Critique",
  high: "Urgent",
  medium: "Normal",
  low: "Faible",
};

/* ── Modèle unifié ── */
export interface RadarMarker {
  id: string;
  category: MarkerCategory;
  state: MarkerState;
  position: { lat: number; lng: number };
  heading?: number;
  label: string;
  sublabel?: string;
  zIndex: number;
  /** CSS class used in SVG mode */
  className: string;
}

/* ── Palette de couleurs par catégorie (HSL values matching CSS vars) ── */
export const CATEGORY_COLORS: Record<MarkerCategory, string> = {
  police: "hsl(214, 84%, 56%)",   // --police
  pompier: "hsl(0, 72%, 51%)",    // --pompier
  medical: "hsl(30, 95%, 55%)",   // --medical
  sos: "hsl(0, 72%, 51%)",        // --critical
  structure: "hsl(142, 71%, 45%)", // --success
};

/* ── Formes Google Maps Symbol paths ── */
export const CATEGORY_SHAPES: Record<MarkerCategory, string> = {
  police: "M -1,-1 L 1,-1 L 0,1 Z",                    // triangle (véhicule directionnel)
  pompier: "M -1,-1 L 1,-1 L 0,1 Z",                   // triangle
  medical: "M -1,-1 L 1,-1 L 0,1 Z",                   // triangle
  sos: "M 0,-1 A 1,1 0 1,1 0,1 A 1,1 0 1,1 0,-1 Z",  // circle (urgence)
  structure: "M -1,-1 L 1,-1 L 1,1 L -1,1 Z",          // square (bâtiment)
};

/* ── Taille du marqueur par état ── */
const STATE_SCALE: Record<MarkerState, number> = {
  active: 10, idle: 7, alert: 12, offline: 5, selected: 14,
};

/* ── Z-index par priorité ── */
const STATE_ZINDEX: Record<MarkerState, number> = {
  alert: 100, selected: 90, active: 50, idle: 10, offline: 1,
};

/**
 * Convertit une Unit en RadarMarker
 *
 * FIREBASE : La Unit vient de la collection `units` (onSnapshot).
 */
export function unitToMarker(unit: Unit, isSelected: boolean): RadarMarker {
  const state: MarkerState = isSelected
    ? "selected"
    : unit.status === "hors_ligne"
      ? "offline"
      : unit.status === "en_intervention"
        ? "active"
        : "idle";

  return {
    id: unit.id,
    category: unit.type as MarkerCategory,
    state,
    position: { lat: unit.lat, lng: unit.lng },
    heading: unit.heading,
    label: unit.callsign,
    sublabel: unit.agentName,
    zIndex: STATE_ZINDEX[state],
    className: `marker marker--${unit.type} marker--${state}`,
  };
}

/**
 * Convertit un SOSCall en RadarMarker
 *
 * FIREBASE : Le SOS vient de la collection `sos_calls` (onSnapshot).
 */
export function sosToMarker(call: SOSCall): RadarMarker {
  return {
    id: call.id,
    category: "sos",
    state: "alert",
    position: { lat: call.lat, lng: call.lng },
    label: call.citizenName,
    sublabel: `${call.type.toUpperCase()} · ${call.id}`,
    zIndex: STATE_ZINDEX.alert,
    className: "marker marker--sos marker--alert",
  };
}

/**
 * Convertit une Structure en RadarMarker
 *
 * FIREBASE : La Structure vient de la collection `structures` (onSnapshot).
 */
export function structureToMarker(structure: Structure, isSelected: boolean): RadarMarker {
  return {
    id: structure.id,
    category: "structure",
    state: isSelected ? "selected" : structure.isOpen ? "idle" : "offline",
    position: { lat: structure.lat, lng: structure.lng },
    label: structure.name,
    sublabel: structure.phone,
    zIndex: isSelected ? STATE_ZINDEX.selected : STATE_ZINDEX.idle,
    className: `marker marker--structure marker--${isSelected ? "selected" : "idle"}`,
  };
}

/**
 * Génère un google.maps.Symbol à partir d'un RadarMarker.
 * À utiliser avec google.maps.Marker ou AdvancedMarkerElement.
 *
 * INTÉGRATION :
 * ```ts
 * import { toGoogleMapsSymbol } from "@/lib/radarMarkers";
 * const symbol = toGoogleMapsSymbol(marker);
 * new google.maps.Marker({ position: marker.position, icon: symbol, map });
 * ```
 */
export function toGoogleMapsSymbol(marker: RadarMarker) {
  return {
    path: CATEGORY_SHAPES[marker.category],
    scale: STATE_SCALE[marker.state],
    fillColor: CATEGORY_COLORS[marker.category],
    fillOpacity: marker.state === "offline" ? 0.4 : 1,
    strokeColor: marker.state === "selected" ? "#ffffff" : "hsl(0, 0%, 6%)",
    strokeWeight: marker.state === "selected" ? 3 : 1,
    rotation: marker.heading ?? 0,
    anchor: { x: 0, y: 0 },
  };
}

/**
 * Convertit les coordonnées GPS en position % sur la carte SVG simulée.
 * Centre de référence : Kinshasa (-4.325, 15.322)
 */
export function toSvgPosition(lat: number, lng: number) {
  return {
    x: 10 + ((lng - 15.26) * 1200) % 80,
    y: 10 + ((lat + 4.37) * 1200) % 80,
  };
}
