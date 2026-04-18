/**
 * Fonctions géospatiales — extraites de mockData.ts
 */

import type { Unit, Structure, UrgencyCategory } from "@/types/models";

/**
 * Calcule la distance en km entre deux points GPS (formule de Haversine).
 */
export function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Retourne les `count` unités disponibles les plus proches d'un point.
 */
export function getNearestUnits(lat: number, lng: number, units: Unit[], count = 3): (Unit & { distance: number; eta: number; hasGPS: boolean })[] {
  return units
    .filter(u => u.status !== "hors_ligne")
    .map(u => {
      const hasGPS = u.lat != null && u.lat !== 0 && u.lng != null && u.lng !== 0;
      const distance = hasGPS ? haversineDistance(lat, lng, u.lat, u.lng) : Infinity;
      return {
        ...u,
        hasGPS,
        distance,
        eta: hasGPS ? Math.round(distance * 3.5 + 2) : 0,
      };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}

/**
 * Retourne les structures les plus proches, filtrées par type d'urgence.
 */
export function getNearestStructures(lat: number, lng: number, structures: Structure[], urgencyType?: UrgencyCategory, count = 5): (Structure & { distance: number; eta: number })[] {
  return structures
    .filter(s => s.isOpen)
    .filter(s => !urgencyType || s.specialties.includes(urgencyType))
    .map(s => ({
      ...s,
      distance: haversineDistance(lat, lng, s.lat, s.lng),
      eta: Math.round(haversineDistance(lat, lng, s.lat, s.lng) * 4 + 3),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}

// ── Point-in-polygon (ray-casting) ──────────────────────────────────────────

/**
 * Détermine si un point (lng, lat) se trouve à l'intérieur d'un anneau de coordonnées.
 * Utilise l'algorithme de ray-casting.
 */
function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Vérifie si un point est à l'intérieur d'un polygone GeoJSON (Polygon ou MultiPolygon).
 */
function pointInGeometry(lng: number, lat: number, geometry: any): boolean {
  if (geometry.type === "Polygon") {
    // First ring is outer boundary, subsequent rings are holes
    if (!pointInRing(lng, lat, geometry.coordinates[0])) return false;
    for (let i = 1; i < geometry.coordinates.length; i++) {
      if (pointInRing(lng, lat, geometry.coordinates[i])) return false;
    }
    return true;
  }
  if (geometry.type === "MultiPolygon") {
    for (const polygon of geometry.coordinates) {
      if (pointInRing(lng, lat, polygon[0])) {
        let inHole = false;
        for (let i = 1; i < polygon.length; i++) {
          if (pointInRing(lng, lat, polygon[i])) { inHole = true; break; }
        }
        if (!inHole) return true;
      }
    }
  }
  return false;
}

export interface HealthZoneInfo {
  zone_sante: string;
  commune: string;
  nb_aires_sante: number;
  nb_villages_avenues: number;
  population: number;
  nb_ess: number;
}

/**
 * Recherche la zone de santé contenant un point GPS donné.
 * Retourne les propriétés de la zone ou null si hors Kinshasa.
 */
export function findHealthZone(lat: number, lng: number, healthZonesGeoJSON: any): HealthZoneInfo | null {
  if (!healthZonesGeoJSON?.features) return null;
  for (const feature of healthZonesGeoJSON.features) {
    if (pointInGeometry(lng, lat, feature.geometry)) {
      return feature.properties as HealthZoneInfo;
    }
  }
  return null;
}
