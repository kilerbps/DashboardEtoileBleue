/**
 * useDispatchRecommendation — Moteur de scoring multi-critères pour dispatch
 * Recommande unité, backup, structure, avec justification
 */

import { useCallback } from "react";
import { haversineDistance } from "@/lib/geo";
import type { Unit, Structure } from "@/types/models";

export interface DispatchRecommendation {
  recommendedUnit: { id: string; callsign: string; type: string; score: number; distance: number; eta: number; justification: string } | null;
  backupUnit: { id: string; callsign: string; type: string; score: number; distance: number; eta: number } | null;
  recommendedFacility: { id: string; name: string; type: string; score: number; distance: number; availableBeds?: number; rejection?: string } | null;
  alternativeFacility: { id: string; name: string; type: string; score: number; distance: number; availableBeds?: number; extraTimeMin: number } | null;
  justification: string;
}

const STATUS_SCORES: Record<string, number> = {
  available: 1.0,
  en_patrouille: 0.6,
  en_intervention: 0.2,
  en_pause: 0.1,
  hors_ligne: 0,
};

const NETWORK_SCORES: Record<string, number> = {
  "4G": 1.0,
  "LTE": 0.9,
  "VSAT": 0.7,
  "3G": 0.4,
};

export function useDispatchRecommendation() {
  const recommend = useCallback((
    targetLat: number,
    targetLng: number,
    units: Unit[] = [],
    structures: Structure[] = [],
    preferredType?: string,
  ): DispatchRecommendation => {
    // Guard: no data
    if (!units.length && !structures.length) {
      return {
        recommendedUnit: null, backupUnit: null,
        recommendedFacility: null, alternativeFacility: null,
        justification: "Aucune unité ou structure disponible.",
      };
    }
    // ── Score units ──
    const activeUnits = units.filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0);
    
    const scoredUnits = activeUnits.map(u => {
      const distance = haversineDistance(targetLat, targetLng, u.lat, u.lng);
      const eta = Math.round(distance * 3.5 + 2);
      
      // Distance score (40%) — inverse, max 50km
      const distScore = Math.max(0, 1 - distance / 50);
      
      // Status score (25%)
      const statusScore = STATUS_SCORES[u.status] ?? 0;
      
      // Battery score (10%)
      const batteryScore = Math.min(1, (u.battery ?? 0) / 100);
      
      // Network score (5%)
      const networkScore = NETWORK_SCORES[u.network] ?? 0.5;
      
      // Type match score (20%)
      const typeScore = !preferredType || u.type === preferredType ? 1.0 : 0.3;
      
      const score = distScore * 0.4 + statusScore * 0.25 + batteryScore * 0.1 + networkScore * 0.05 + typeScore * 0.2;
      
      return { id: u.id, callsign: u.callsign, type: u.type, status: u.status, score: Math.round(score * 100) / 100, distance: Math.round(distance * 10) / 10, eta, battery: u.battery, network: u.network };
    }).sort((a, b) => b.score - a.score);

    const best = scoredUnits[0] || null;
    const backup = scoredUnits[1] || null;

    // ── Score structures ──
    const openStructures = structures.filter(s => s.isOpen && s.lat !== 0 && s.lng !== 0);
    
    const scoredStructures = openStructures.map(s => {
      const distance = haversineDistance(targetLat, targetLng, s.lat, s.lng);
      const eta = Math.round(distance * 4 + 3);
      
      // Distance score (40%)
      const distScore = Math.max(0, 1 - distance / 30);
      
      // Capacity score (30%)
      const beds = s.availableBeds ?? 0;
      const capacity = s.capacity || 1;
      const occupancyRate = 1 - beds / capacity;
      const capacityScore = beds > 0 ? Math.min(1, beds / 10) : 0;
      
      // Type match (30%) — hospitals and health centers preferred
      const typeScore = s.type === "hopital" ? 1.0 : s.type === "centre_sante" ? 0.8 : s.type === "maternite" ? 0.6 : 0.3;
      
      const score = distScore * 0.4 + capacityScore * 0.3 + typeScore * 0.3;
      
      const isSaturated = occupancyRate > 0.9 || beds === 0;
      
      return { id: s.id, name: s.name, type: s.type, score: Math.round(score * 100) / 100, distance: Math.round(distance * 10) / 10, eta, availableBeds: beds, isSaturated };
    }).sort((a, b) => b.score - a.score);

    // Find best non-saturated structure
    const bestFacility = scoredStructures[0] || null;
    const closestFacility = scoredStructures.sort((a, b) => a.distance - b.distance)[0] || null;
    
    let recommendedFacility: DispatchRecommendation["recommendedFacility"] = null;
    let alternativeFacility: DispatchRecommendation["alternativeFacility"] = null;

    if (bestFacility) {
      if (bestFacility.isSaturated && scoredStructures.length > 1) {
        const alt = scoredStructures.find(s => !s.isSaturated && s.id !== bestFacility.id);
        recommendedFacility = {
          id: bestFacility.id, name: bestFacility.name, type: bestFacility.type,
          score: bestFacility.score, distance: bestFacility.distance,
          availableBeds: bestFacility.availableBeds,
          rejection: "Capacité faible",
        };
        if (alt) {
          alternativeFacility = {
            id: alt.id, name: alt.name, type: alt.type,
            score: alt.score, distance: alt.distance,
            availableBeds: alt.availableBeds,
            extraTimeMin: Math.max(0, alt.eta - bestFacility.eta),
          };
        }
      } else {
        recommendedFacility = {
          id: bestFacility.id, name: bestFacility.name, type: bestFacility.type,
          score: bestFacility.score, distance: bestFacility.distance,
          availableBeds: bestFacility.availableBeds,
        };
        // Provide alternative anyway
        const alt = scoredStructures.find(s => s.id !== bestFacility.id);
        if (alt) {
          alternativeFacility = {
            id: alt.id, name: alt.name, type: alt.type,
            score: alt.score, distance: alt.distance,
            availableBeds: alt.availableBeds,
            extraTimeMin: Math.max(0, alt.eta - bestFacility.eta),
          };
        }
      }
    }

    // ── Justification ──
    const parts: string[] = [];
    if (best) {
      parts.push(`${best.callsign} recommandée : ${best.eta} min, batterie ${best.battery}%, réseau ${best.network}`);
      if (best.status === "available") parts.push("disponible");
    }
    if (recommendedFacility?.rejection) {
      parts.push(`Structure la plus proche non recommandée : ${recommendedFacility.rejection}`);
      if (alternativeFacility) {
        parts.push(`Alternative à +${alternativeFacility.extraTimeMin} min`);
      }
    }

    return {
      recommendedUnit: best ? {
        id: best.id, callsign: best.callsign, type: best.type,
        score: best.score, distance: best.distance, eta: best.eta,
        justification: `Distance ${best.distance}km, ETA ~${best.eta}min, batterie ${best.battery}%`,
      } : null,
      backupUnit: backup ? {
        id: backup.id, callsign: backup.callsign, type: backup.type,
        score: backup.score, distance: backup.distance, eta: backup.eta,
      } : null,
      recommendedFacility,
      alternativeFacility,
      justification: parts.join(". ") + ".",
    };
  }, []);

  return { recommend };
}
