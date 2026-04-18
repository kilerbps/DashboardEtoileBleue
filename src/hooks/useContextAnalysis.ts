/**
 * useContextAnalysis — Analyse contextuelle automatique autour d'un point GPS
 * Calcule les ressources, structures, incidents et zones dans 3 rayons concentriques
 */

import { useMemo, useCallback } from "react";
import { haversineDistance } from "@/lib/geo";
import { findHealthZone, type HealthZoneInfo } from "@/lib/geo";
import healthZonesGeoJSON from "@/data/kinshasa-health-zones.json";
import type { Unit, Structure } from "@/types/models";

// ── Types ──

export interface ZoneAnalysis {
  radius: number;
  units: { total: number; medical: number; police: number; pompier: number; available: number };
  structures: { total: number; withBeds: number; totalBeds: number };
  incidents: number;
}

export interface ContextAnalysisResult {
  lat: number;
  lng: number;
  zones: ZoneAnalysis[];
  nearestUnit: { callsign: string; type: string; distance: number; eta: number } | null;
  nearestStructure: { name: string; type: string; distance: number; availableBeds?: number } | null;
  healthZone: HealthZoneInfo | null;
  incidentDensity: "faible" | "moyenne" | "forte";
  totalIncidentsNearby: number;
  summary: string;
}

const RADII = [2, 5, 10];

export function useContextAnalysis() {
  const geoJSON = useMemo(() => healthZonesGeoJSON, []);

  const analyzeContextAroundPoint = useCallback((
    lat: number,
    lng: number,
    units: Unit[],
    structures: Structure[],
    incidents: Array<{ id: string; location_lat: number | null; location_lng: number | null; priority: string; status: string; created_at?: string }>,
  ): ContextAnalysisResult => {
    const activeUnits = units.filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0);
    const openStructures = structures.filter(s => s.isOpen && s.lat !== 0 && s.lng !== 0);

    // Filter recent incidents (last 7 days) with valid GPS
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentIncidents = (incidents.length > 500 ? incidents.slice(0, 500) : incidents).filter(i => {
      if (!i.location_lat || !i.location_lng) return false;
      if (i.created_at) {
        return new Date(i.created_at).getTime() >= sevenDaysAgo;
      }
      return true;
    });

    // Compute distances once
    const unitDistances = activeUnits.map(u => ({
      unit: u,
      distance: haversineDistance(lat, lng, u.lat, u.lng),
    })).sort((a, b) => a.distance - b.distance);

    const structDistances = openStructures.map(s => ({
      structure: s,
      distance: haversineDistance(lat, lng, s.lat, s.lng),
    })).sort((a, b) => a.distance - b.distance);

    const incidentDistances = recentIncidents.map(i => ({
      incident: i,
      distance: haversineDistance(lat, lng, i.location_lat!, i.location_lng!),
    }));

    // Analyze per zone
    const zones: ZoneAnalysis[] = RADII.map(radius => {
      const zoneUnits = unitDistances.filter(u => u.distance <= radius);
      const zoneStructs = structDistances.filter(s => s.distance <= radius);
      const zoneIncidents = incidentDistances.filter(i => i.distance <= radius);

      return {
        radius,
        units: {
          total: zoneUnits.length,
          medical: zoneUnits.filter(u => u.unit.type === "medical").length,
          police: zoneUnits.filter(u => u.unit.type === "police").length,
          pompier: zoneUnits.filter(u => u.unit.type === "pompier").length,
          available: zoneUnits.filter(u => u.unit.status === "available").length,
        },
        structures: {
          total: zoneStructs.length,
          withBeds: zoneStructs.filter(s => (s.structure.availableBeds ?? 0) > 0).length,
          totalBeds: zoneStructs.reduce((sum, s) => sum + (s.structure.availableBeds ?? 0), 0),
        },
        incidents: zoneIncidents.length,
      };
    });

    // Nearest unit & structure
    const nearestUnit = unitDistances.length > 0 ? {
      callsign: unitDistances[0].unit.callsign,
      type: unitDistances[0].unit.type,
      distance: Math.round(unitDistances[0].distance * 10) / 10,
      eta: Math.round(unitDistances[0].distance * 3.5 + 2),
    } : null;

    const nearestStructure = structDistances.length > 0 ? {
      name: structDistances[0].structure.name,
      type: structDistances[0].structure.type,
      distance: Math.round(structDistances[0].distance * 10) / 10,
      availableBeds: structDistances[0].structure.availableBeds,
    } : null;

    // Health zone lookup
    const healthZone = findHealthZone(lat, lng, geoJSON);

    // Incident density (within 5km)
    const incidentsIn5km = zones[1]?.incidents ?? 0;
    const incidentDensity: "faible" | "moyenne" | "forte" =
      incidentsIn5km >= 15 ? "forte" : incidentsIn5km >= 5 ? "moyenne" : "faible";

    const totalIncidentsNearby = zones[2]?.incidents ?? 0;

    // Generate summary
    const summaryParts: string[] = [];

    if (nearestUnit) {
      const typeLabel = nearestUnit.type === "medical" ? "ambulance" : nearestUnit.type === "police" ? "unité police" : "unité pompier";
      summaryParts.push(`${nearestUnit.distance} km d'une ${typeLabel} (${nearestUnit.callsign}, ETA ~${nearestUnit.eta} min)`);
    }

    if (nearestStructure) {
      const bedInfo = nearestStructure.availableBeds != null && nearestStructure.availableBeds > 0
        ? ` avec ${nearestStructure.availableBeds} lits`
        : "";
      summaryParts.push(`${nearestStructure.distance} km d'un ${nearestStructure.type === "hopital" ? "hôpital" : "centre de santé"}${bedInfo}`);
    }

    if (incidentDensity === "forte") {
      summaryParts.push("zone à forte récurrence d'incidents");
    } else if (incidentDensity === "moyenne") {
      summaryParts.push("zone à densité moyenne d'incidents");
    }

    if (healthZone) {
      summaryParts.push(`zone de santé ${healthZone.zone_sante}`);
    }

    const summary = summaryParts.length > 0
      ? `Point situé à ${summaryParts.join(", ")}.`
      : "Aucune donnée contextuelle disponible pour ce point.";

    return {
      lat, lng, zones, nearestUnit, nearestStructure,
      healthZone, incidentDensity, totalIncidentsNearby, summary,
    };
  }, [geoJSON]);

  return { analyzeContextAroundPoint };
}
