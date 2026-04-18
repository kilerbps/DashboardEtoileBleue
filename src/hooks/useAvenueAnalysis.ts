/**
 * useAvenueAnalysis — Intelligence tactique d'avenue
 * Segmentation, corridor opérationnel, axe chaud, points d'accès
 */

import { useCallback } from "react";
import { haversineDistance } from "@/lib/geo";
import type { Unit, Structure } from "@/types/models";

// ── Types ──

export interface AvenueSegment {
  index: number;
  startCoord: [number, number];
  endCoord: [number, number];
  midpoint: [number, number];
  lengthM: number;
  riskScore: number; // 0-1
  incidentCount: number;
}

export interface AvenueIntersection {
  coord: [number, number];
  angleDeg: number;
  index: number;
}

export interface AvenueAccessPoint {
  label: string;
  coord: [number, number];
  type: "entry_a" | "entry_b" | "recommended" | "secondary";
  nearestUnitCallsign?: string;
  nearestUnitDistance?: number;
  nearestUnitEta?: number;
}

export interface CorridorAnalysis {
  widthM: number;
  unitsInside: Array<{ id: string; callsign: string; type: string; status: string; distance: number }>;
  structuresInside: Array<{ id: string; name: string; type: string; distance: number; availableBeds?: number }>;
  incidentsInside: number;
}

export interface HotAxisStats {
  incidents7d: number;
  incidents30d: number;
  peakHours: string[];
  dominantType: string;
  avgResponseTimeMin: number | null;
  summary: string;
}

export interface AvenueAnalysisResult {
  name: string;
  totalLengthM: number;
  orientation: string;
  segments: AvenueSegment[];
  intersections: AvenueIntersection[];
  accessPoints: AvenueAccessPoint[];
  corridor: CorridorAnalysis;
  hotAxis: HotAxisStats;
  riskScore: number;
  summary: string;
  coordinates: [number, number][];
}

// ── Geometry helpers ──

function segmentLengthM(a: [number, number], b: [number, number]): number {
  return haversineDistance(a[1], a[0], b[1], b[0]) * 1000;
}

function pointToSegmentDistanceKm(
  p: [number, number], // [lng, lat]
  a: [number, number],
  b: [number, number],
): number {
  // Project point onto segment using haversine approximation
  const dAB = haversineDistance(a[1], a[0], b[1], b[0]);
  if (dAB < 0.001) return haversineDistance(p[1], p[0], a[1], a[0]);
  
  const dAP = haversineDistance(a[1], a[0], p[1], p[0]);
  const dBP = haversineDistance(b[1], b[0], p[1], p[0]);
  
  // If projection falls outside segment, use nearest endpoint
  const t = Math.max(0, Math.min(1, 
    ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) /
    ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1)
  ));
  
  const projLng = a[0] + t * (b[0] - a[0]);
  const projLat = a[1] + t * (b[1] - a[1]);
  
  return haversineDistance(p[1], p[0], projLat, projLng);
}

function pointToLineDistanceKm(
  point: [number, number],
  lineCoords: [number, number][],
): number {
  let minDist = Infinity;
  for (let i = 0; i < lineCoords.length - 1; i++) {
    const d = pointToSegmentDistanceKm(point, lineCoords[i], lineCoords[i + 1]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function angleBetweenSegments(a: [number, number], b: [number, number], c: [number, number]): number {
  const v1 = [b[0] - a[0], b[1] - a[1]];
  const v2 = [c[0] - b[0], c[1] - b[1]];
  const dot = v1[0] * v2[0] + v1[1] * v2[1];
  const mag1 = Math.sqrt(v1[0] ** 2 + v1[1] ** 2);
  const mag2 = Math.sqrt(v2[0] ** 2 + v2[1] ** 2);
  if (mag1 < 1e-10 || mag2 < 1e-10) return 0;
  const cosAngle = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return Math.acos(cosAngle) * (180 / Math.PI);
}

function computeOrientation(coords: [number, number][]): string {
  if (coords.length < 2) return "indéterminée";
  const first = coords[0];
  const last = coords[coords.length - 1];
  const dLng = last[0] - first[0];
  const dLat = last[1] - first[1];
  const angle = Math.atan2(dLng, dLat) * (180 / Math.PI);
  const normalized = ((angle % 360) + 360) % 360;
  if (normalized < 22.5 || normalized >= 337.5) return "N→S";
  if (normalized < 67.5) return "NE→SO";
  if (normalized < 112.5) return "E→O";
  if (normalized < 157.5) return "SE→NO";
  if (normalized < 202.5) return "S→N";
  if (normalized < 247.5) return "SO→NE";
  if (normalized < 292.5) return "O→E";
  return "NO→SE";
}

// ── Hook ──

export function useAvenueAnalysis() {
  const analyzeAvenue = useCallback((
    name: string,
    coordinates: [number, number][],
    units: Unit[] = [],
    structures: Structure[] = [],
    incidents: Array<{ id: string; location_lat: number | null; location_lng: number | null; priority: string; status: string; type?: string; created_at?: string }> = [],
    corridorWidthM: number = 100,
  ): AvenueAnalysisResult => {
    const coords = coordinates;
    // Guard: need at least 2 points
    if (coords.length < 2) {
      return {
        name, totalLengthM: 0, orientation: "indéterminée", segments: [], intersections: [],
        accessPoints: [], corridor: { widthM: corridorWidthM, unitsInside: [], structuresInside: [], incidentsInside: 0 },
        hotAxis: { incidents7d: 0, incidents30d: 0, peakHours: [], dominantType: "general", avgResponseTimeMin: null, summary: "Données insuffisantes." },
        riskScore: 0, summary: "Axe trop court pour analyse.", coordinates: coords,
      };
    }
    
    // ── Total length ──
    let totalLengthM = 0;
    for (let i = 1; i < coords.length; i++) {
      totalLengthM += segmentLengthM(coords[i - 1], coords[i]);
    }

    // ── Segmentation (~200m blocks) ──
    const SEGMENT_TARGET_M = 200;
    const numSegments = Math.max(1, Math.round(totalLengthM / SEGMENT_TARGET_M));
    const segments: AvenueSegment[] = [];
    
    // Cumulative distances
    const cumDist = [0];
    for (let i = 1; i < coords.length; i++) {
      cumDist.push(cumDist[i - 1] + segmentLengthM(coords[i - 1], coords[i]));
    }
    
    const segLen = totalLengthM / numSegments;
    for (let s = 0; s < numSegments; s++) {
      const startDist = s * segLen;
      const endDist = (s + 1) * segLen;
      const startCoord = interpolateAtDistance(coords, cumDist, startDist);
      const endCoord = interpolateAtDistance(coords, cumDist, endDist);
      const midpoint: [number, number] = [
        (startCoord[0] + endCoord[0]) / 2,
        (startCoord[1] + endCoord[1]) / 2,
      ];
      segments.push({
        index: s,
        startCoord,
        endCoord,
        midpoint,
        lengthM: segLen,
        riskScore: 0,
        incidentCount: 0,
      });
    }

    // ── Filter incidents with GPS (cap at 500) ──
    const now = Date.now();
    const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    const gpsIncidents = (incidents.length > 500 ? incidents.slice(0, 500) : incidents)
      .filter(i => i.location_lat && i.location_lng);
    
    const corridorWidthKm = corridorWidthM / 1000;

    // ── Per-segment incident counting (100m buffer) ──
    const segmentBufferKm = 0.1;
    gpsIncidents.forEach(inc => {
      const pt: [number, number] = [inc.location_lng!, inc.location_lat!];
      for (const seg of segments) {
        const d = pointToSegmentDistanceKm(pt, seg.startCoord, seg.endCoord);
        if (d <= segmentBufferKm) {
          seg.incidentCount++;
        }
      }
    });

    // Risk scores
    const maxIncidents = Math.max(1, ...segments.map(s => s.incidentCount));
    segments.forEach(seg => {
      seg.riskScore = Math.min(1, seg.incidentCount / maxIncidents);
    });

    // ── Intersections (angle > 30°) ──
    const intersections: AvenueIntersection[] = [];
    for (let i = 1; i < coords.length - 1; i++) {
      const angle = angleBetweenSegments(coords[i - 1], coords[i], coords[i + 1]);
      const deviation = 180 - angle; // deviation from straight
      if (deviation > 30) {
        intersections.push({ coord: coords[i], angleDeg: Math.round(deviation), index: i });
      }
    }

    // ── Corridor analysis ──
    const activeUnits = units.filter(u => u.status !== "hors_ligne" && u.lat !== 0 && u.lng !== 0);
    const openStructures = structures.filter(s => s.isOpen && s.lat !== 0 && s.lng !== 0);

    const corridorUnits = activeUnits
      .map(u => {
        const d = pointToLineDistanceKm([u.lng, u.lat], coords);
        return { id: u.id, callsign: u.callsign, type: u.type, status: u.status, distance: Math.round(d * 1000) };
      })
      .filter(u => u.distance <= corridorWidthM)
      .sort((a, b) => a.distance - b.distance);

    const corridorStructures = openStructures
      .map(s => {
        const d = pointToLineDistanceKm([s.lng, s.lat], coords);
        return { id: s.id, name: s.name, type: s.type, distance: Math.round(d * 1000), availableBeds: s.availableBeds };
      })
      .filter(s => s.distance <= corridorWidthM)
      .sort((a, b) => a.distance - b.distance);

    const corridorIncidents = gpsIncidents.filter(i => {
      const d = pointToLineDistanceKm([i.location_lng!, i.location_lat!], coords);
      return d <= corridorWidthKm;
    });

    // ── Hot axis stats ──
    const recent7d = corridorIncidents.filter(i => i.created_at && new Date(i.created_at).getTime() >= sevenDaysAgo);
    const recent30d = corridorIncidents.filter(i => i.created_at && new Date(i.created_at).getTime() >= thirtyDaysAgo);

    // Peak hours
    const hourCounts = new Array(24).fill(0);
    recent30d.forEach(i => {
      if (i.created_at) {
        const h = new Date(i.created_at).getHours();
        hourCounts[h]++;
      }
    });
    const maxHourCount = Math.max(1, ...hourCounts);
    const peakHours: string[] = [];
    hourCounts.forEach((count, h) => {
      if (count >= maxHourCount * 0.7 && count > 0) {
        peakHours.push(`${h.toString().padStart(2, "0")}:00-${((h + 1) % 24).toString().padStart(2, "0")}:00`);
      }
    });

    // Dominant incident type
    const typeCounts: Record<string, number> = {};
    recent30d.forEach(i => {
      const t = (i as any).type || "general";
      typeCounts[t] = (typeCounts[t] || 0) + 1;
    });
    const dominantType = Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "general";

    const hotAxisSummary = peakHours.length > 0
      ? `Axe dense entre ${peakHours.join(", ")}, ${recent7d.length} incidents sur 7j.`
      : `${recent7d.length} incidents sur 7j, pas de pic horaire identifié.`;

    // ── Access points ──
    const accessPoints: AvenueAccessPoint[] = [];
    
    // Entry A (first point)
    accessPoints.push({ label: "Entrée A", coord: coords[0], type: "entry_a" });
    // Entry B (last point)
    accessPoints.push({ label: "Entrée B", coord: coords[coords.length - 1], type: "entry_b" });
    
    // Recommended: closest to nearest available unit
    const availableUnits = activeUnits.filter(u => u.status === "available");
    if (availableUnits.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      let bestUnit: typeof availableUnits[0] | null = null;
      
      // Check entry A, entry B, and midpoints of segments
      const checkPoints = [coords[0], coords[coords.length - 1], ...segments.map(s => s.midpoint)];
      
      for (let pi = 0; pi < checkPoints.length; pi++) {
        const pt = checkPoints[pi];
        for (const u of availableUnits) {
          const d = haversineDistance(pt[1], pt[0], u.lat, u.lng);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = pi;
            bestUnit = u;
          }
        }
      }

      if (bestUnit && bestIdx >= 2) {
        // Midpoint of a segment — only if different from entries
        accessPoints.push({
          label: "Accès recommandé",
          coord: checkPoints[bestIdx],
          type: "recommended",
          nearestUnitCallsign: bestUnit.callsign,
          nearestUnitDistance: Math.round(bestDist * 10) / 10,
          nearestUnitEta: Math.round(bestDist * 3.5 + 2),
        });
      } else {
        // Enhance existing entry
        const entryIdx = bestIdx === 0 ? 0 : 1;
        accessPoints[entryIdx].type = "recommended";
        accessPoints[entryIdx].nearestUnitCallsign = bestUnit?.callsign;
        accessPoints[entryIdx].nearestUnitDistance = Math.round(bestDist * 10) / 10;
        accessPoints[entryIdx].nearestUnitEta = Math.round(bestDist * 3.5 + 2);
      }
    }

    // ── Global risk score ──
    const riskScore = segments.length > 0
      ? Math.round(segments.reduce((sum, s) => sum + s.riskScore, 0) / segments.length * 100) / 100
      : 0;

    // ── Summary ──
    const criticalSegments = segments.filter(s => s.riskScore >= 0.7).length;
    const summaryParts = [
      `Axe de ${(totalLengthM / 1000).toFixed(1)}km`,
      `${segments.length} segments`,
    ];
    if (criticalSegments > 0) summaryParts.push(`${criticalSegments} segments critiques`);
    if (corridorUnits.length > 0) summaryParts.push(`${corridorUnits.length} unités dans le corridor`);
    if (corridorStructures.length > 0) summaryParts.push(`${corridorStructures.length} structures proches`);
    if (peakHours.length > 0) summaryParts.push(`dense entre ${peakHours[0]}`);

    return {
      name,
      totalLengthM: Math.round(totalLengthM),
      orientation: computeOrientation(coords),
      segments,
      intersections,
      accessPoints,
      corridor: {
        widthM: corridorWidthM,
        unitsInside: corridorUnits,
        structuresInside: corridorStructures,
        incidentsInside: corridorIncidents.length,
      },
      hotAxis: {
        incidents7d: recent7d.length,
        incidents30d: recent30d.length,
        peakHours,
        dominantType,
        avgResponseTimeMin: null,
        summary: hotAxisSummary,
      },
      riskScore,
      summary: summaryParts.join(", ") + ".",
      coordinates: coords,
    };
  }, []);

  return { analyzeAvenue };
}

// ── Interpolation helper ──

function interpolateAtDistance(
  coords: [number, number][],
  cumDist: number[],
  targetDist: number,
): [number, number] {
  if (targetDist <= 0) return coords[0];
  if (targetDist >= cumDist[cumDist.length - 1]) return coords[coords.length - 1];
  
  for (let i = 1; i < coords.length; i++) {
    if (cumDist[i] >= targetDist) {
      const segLen = cumDist[i] - cumDist[i - 1];
      const t = segLen > 0 ? (targetDist - cumDist[i - 1]) / segLen : 0;
      return [
        coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]),
        coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1]),
      ];
    }
  }
  return coords[coords.length - 1];
}
