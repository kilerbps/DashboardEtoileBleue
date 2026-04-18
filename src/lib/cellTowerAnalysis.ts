/**
 * cellTowerAnalysis — Helpers avancés pour l'exploitation des données OpenCellID
 * Heatmap, dominance, statistiques réseau contextuelles
 */
import type { CellTower } from "@/types/models";
import { getOperatorInfo, getSignalQuality, getCoverageAt } from "@/hooks/useCellTowers";

// ─── Network density stats for a given point ────────────────────────────────

export interface NetworkDensityStats {
  towersIn500m: number;
  towersIn1km: number;
  towersIn2km: number;
  dominantOperator: string;
  dominantColor: string;
  dominantRadio: string;
  operatorShares: Array<{ name: string; color: string; count: number; pct: number; radios: string[] }>;
  locationReliability: "haute" | "moyenne" | "basse" | "nulle";
  reliabilityLabel: string;
  estimatedPrecisionM: number;
  bestSignalLabel: string;
  bestSignalColor: string;
}

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getNetworkDensityStats(towers: CellTower[], lat: number, lng: number): NetworkDensityStats | null {
  if (!towers.length || !lat || !lng) return null;

  const withDist = towers.map(t => ({ ...t, dist: haversineM(lat, lng, t.lat, t.lng) }));
  const in500 = withDist.filter(t => t.dist <= 500);
  const in1k = withDist.filter(t => t.dist <= 1000);
  const in2k = withDist.filter(t => t.dist <= 2000);

  // Estimate precision based on density
  let reliability: NetworkDensityStats["locationReliability"];
  let reliabilityLabel: string;
  let estimatedPrecisionM: number;
  if (in500.length >= 5) { reliability = "haute"; reliabilityLabel = "Haute (dense)"; estimatedPrecisionM = 150; }
  else if (in1k.length >= 3) { reliability = "moyenne"; reliabilityLabel = "Moyenne"; estimatedPrecisionM = 500; }
  else if (in2k.length >= 1) { reliability = "basse"; reliabilityLabel = "Basse"; estimatedPrecisionM = 1500; }
  else { reliability = "nulle"; reliabilityLabel = "Zone aveugle"; estimatedPrecisionM = 5000; }

  // Operator shares from 2km
  const opMap = new Map<string, { name: string; color: string; count: number; radios: Set<string> }>();
  for (const t of in2k) {
    const op = getOperatorInfo(t.mnc);
    const ex = opMap.get(op.name);
    if (ex) { ex.count++; ex.radios.add(t.radio); }
    else opMap.set(op.name, { name: op.name, color: op.color, count: 1, radios: new Set([t.radio]) });
  }
  const shares = Array.from(opMap.values())
    .sort((a, b) => b.count - a.count)
    .map(o => ({ name: o.name, color: o.color, count: o.count, pct: Math.round(o.count / Math.max(in2k.length, 1) * 100), radios: Array.from(o.radios) }));

  const dominant = shares[0];
  const allRadios = in2k.map(t => t.radio);
  const dominantRadio = allRadios.includes("LTE") ? "LTE" : allRadios.includes("UMTS") ? "UMTS" : "GSM";
  const bestSig = in2k.length ? Math.max(...in2k.map(t => t.averageSignalStrength)) : -120;
  const sq = getSignalQuality(bestSig);

  return {
    towersIn500m: in500.length,
    towersIn1km: in1k.length,
    towersIn2km: in2k.length,
    dominantOperator: dominant?.name || "Aucun",
    dominantColor: dominant?.color || "#6B7280",
    dominantRadio,
    operatorShares: shares,
    locationReliability: reliability,
    reliabilityLabel,
    estimatedPrecisionM,
    bestSignalLabel: sq.label,
    bestSignalColor: sq.color,
  };
}

// ─── Operator dominance grid for fill layer ─────────────────────────────────

export interface DominanceCell {
  lat: number;
  lng: number;
  operator: string;
  color: string;
}

export function computeDominanceGrid(towers: CellTower[], bbox: { latmin: number; latmax: number; lonmin: number; lonmax: number }, resolution = 0.005): DominanceCell[] {
  if (towers.length < 2) return [];
  const cells: DominanceCell[] = [];
  for (let lat = bbox.latmin; lat <= bbox.latmax; lat += resolution) {
    for (let lng = bbox.lonmin; lng <= bbox.lonmax; lng += resolution) {
      // Find nearest tower
      let minDist = Infinity;
      let nearestOp = { name: "Inconnu", color: "#6B7280" };
      for (const t of towers) {
        const d = (t.lat - lat) ** 2 + (t.lng - lng) ** 2;
        if (d < minDist) { minDist = d; nearestOp = getOperatorInfo(t.mnc); }
      }
      cells.push({ lat, lng, operator: nearestOp.name, color: nearestOp.color });
    }
  }
  return cells;
}

// ─── Heatmap weight normalization ───────────────────────────────────────────

export function buildHeatmapFeatures(towers: CellTower[]): GeoJSON.Feature[] {
  if (!towers.length) return [];
  // Normalize signal to 0-1
  const signals = towers.map(t => t.averageSignalStrength || -110);
  const minSig = Math.min(...signals);
  const maxSig = Math.max(...signals);
  const range = maxSig - minSig || 1;

  return towers.map(t => ({
    type: "Feature" as const,
    properties: {
      weight: ((t.averageSignalStrength || -110) - minSig) / range,
      range: t.range || 500,
      signal: t.averageSignalStrength || -110,
    },
    geometry: {
      type: "Point" as const,
      coordinates: [t.lng, t.lat],
    },
  }));
}

// ─── Operator filter helpers ────────────────────────────────────────────────

export const OPERATORS = [
  { mnc: "01", name: "Vodacom", color: "#E60000" },
  { mnc: "05", name: "Airtel", color: "#FF6B00" },
  { mnc: "86", name: "Orange", color: "#FF8C00" },
  { mnc: "02", name: "Tigo", color: "#00A0D2" },
  { mnc: "04", name: "Africell", color: "#4CAF50" },
];

export const RADIO_TYPES = ["GSM", "UMTS", "LTE"] as const;
