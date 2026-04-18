/**
 * useCellTowers — Charge les antennes relais via OpenCellID proxy
 * 
 * OPTIMISÉ : Chargement strictement progressif par viewport.
 * - Pas de pré-chargement provincial (supprimé)
 * - Debounce 600ms sur viewport changes
 * - Annulation des requêtes en vol (AbortController)
 * - Cache borné en mémoire (max 20 tuiles)
 * - Seuils par zoom : pas de chargement sous zoom 11
 * - Limite adaptative selon le zoom
 */
import { useState, useEffect, useRef, useCallback } from "react";
import type { CellTower } from "@/types/models";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const MAX_CACHE_ENTRIES = 20;
const DEBOUNCE_MS = 600;
const MIN_ZOOM_FOR_TOWERS = 11;

export interface CellTowersMeta {
  fromCache?: boolean;
  quotaExhausted?: boolean;
  quotaRemaining?: number;
  error?: string;
  [key: string]: any;
}

const MNC_OPERATORS: Record<string, { name: string; color: string }> = {
  "01": { name: "Vodacom", color: "#E60000" },
  "05": { name: "Airtel", color: "#FF6B00" },
  "86": { name: "Orange", color: "#FF8C00" },
  "02": { name: "Tigo", color: "#00A0D2" },
  "04": { name: "Africell", color: "#4CAF50" },
};

export function getOperatorInfo(mnc: number): { name: string; color: string } {
  const key = String(mnc).padStart(2, "0");
  return MNC_OPERATORS[key] || { name: `MNC ${mnc}`, color: "#6B7280" };
}

export function getSignalQuality(dBm: number): { label: string; level: "fort" | "moyen" | "faible" | "critique"; color: string } {
  if (dBm >= -70) return { label: "Fort", level: "fort", color: "#22c55e" };
  if (dBm >= -85) return { label: "Moyen", level: "moyen", color: "#f59e0b" };
  if (dBm >= -100) return { label: "Faible", level: "faible", color: "#f97316" };
  return { label: "Critique", level: "critique", color: "#ef4444" };
}

export function getReliability(samples: number): { label: string; level: "haute" | "moyenne" | "basse" } {
  if (samples >= 50) return { label: "Haute", level: "haute" };
  if (samples >= 10) return { label: "Moyenne", level: "moyenne" };
  return { label: "Basse", level: "basse" };
}

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface CoverageInfo {
  towersInRange: number;
  dominantOperator: string;
  dominantColor: string;
  dominantRadio: string;
  bestSignal: { label: string; level: string; color: string };
  operators: Array<{ name: string; color: string; count: number; radios: string[] }>;
  nearestTower: { distance: number; operator: string; radio: string } | null;
}

export function getCoverageAt(towers: CellTower[], lat: number, lng: number, radiusM = 500): CoverageInfo | null {
  if (!towers.length || !lat || !lng) return null;

  const nearby = towers
    .map(t => ({ ...t, dist: haversineM(lat, lng, t.lat, t.lng) }))
    .filter(t => t.dist <= radiusM)
    .sort((a, b) => a.dist - b.dist);

  if (!nearby.length) {
    const allWithDist = towers.map(t => ({ ...t, dist: haversineM(lat, lng, t.lat, t.lng) })).sort((a, b) => a.dist - b.dist);
    const nearest = allWithDist[0];
    if (!nearest) return null;
    const op = getOperatorInfo(nearest.mnc);
    return {
      towersInRange: 0,
      dominantOperator: "Aucun",
      dominantColor: "#6B7280",
      dominantRadio: "—",
      bestSignal: { label: "Hors couverture", level: "critique", color: "#ef4444" },
      operators: [],
      nearestTower: { distance: Math.round(nearest.dist), operator: op.name, radio: nearest.radio },
    };
  }

  const opMap = new Map<string, { name: string; color: string; count: number; radios: Set<string>; bestSignal: number }>();
  for (const t of nearby) {
    const op = getOperatorInfo(t.mnc);
    const existing = opMap.get(op.name);
    if (existing) {
      existing.count++;
      existing.radios.add(t.radio);
      if (t.averageSignalStrength > existing.bestSignal) existing.bestSignal = t.averageSignalStrength;
    } else {
      opMap.set(op.name, { name: op.name, color: op.color, count: 1, radios: new Set([t.radio]), bestSignal: t.averageSignalStrength });
    }
  }

  const operators = Array.from(opMap.values())
    .sort((a, b) => b.count - a.count)
    .map(o => ({ name: o.name, color: o.color, count: o.count, radios: Array.from(o.radios) }));

  const dominant = operators[0];
  const bestSignalValue = Math.max(...nearby.map(t => t.averageSignalStrength));
  const nearest = nearby[0];
  const nearestOp = getOperatorInfo(nearest.mnc);

  const allRadios = nearby.map(t => t.radio);
  const dominantRadio = allRadios.includes("LTE") ? "LTE" : allRadios.includes("UMTS") ? "UMTS" : "GSM";

  return {
    towersInRange: nearby.length,
    dominantOperator: dominant.name,
    dominantColor: dominant.color,
    dominantRadio,
    bestSignal: getSignalQuality(bestSignalValue),
    operators,
    nearestTower: { distance: Math.round(nearest.dist), operator: nearestOp.name, radio: nearest.radio },
  };
}

export function formatCoverageShort(coverage: CoverageInfo | null): string {
  if (!coverage) return "";
  if (coverage.towersInRange === 0 && coverage.nearestTower) {
    return `📶 Hors couverture · ${coverage.nearestTower.operator} à ${coverage.nearestTower.distance}m`;
  }
  if (coverage.towersInRange === 0) return "";
  return `📶 ${coverage.dominantOperator} ${coverage.dominantRadio} (${coverage.bestSignal.label})`;
}

// ─── BBOX ───
export interface BBox {
  latmin: number; latmax: number; lonmin: number; lonmax: number;
}

function bboxKey(bbox: BBox): string {
  return `${bbox.latmin.toFixed(3)}_${bbox.latmax.toFixed(3)}_${bbox.lonmin.toFixed(3)}_${bbox.lonmax.toFixed(3)}`;
}

function towerKey(t: CellTower): string {
  return `${t.mcc}-${t.mnc}-${t.lac}-${t.cellid}`;
}

function mapCells(cells: any[]): CellTower[] {
  return cells.map((c: any) => ({
    lat: c.lat,
    lng: c.lon,
    mcc: c.mcc,
    mnc: c.mnc,
    lac: c.lac,
    cellid: c.cellid,
    radio: c.radio || "GSM",
    range: c.range || 1000,
    samples: c.samples || 0,
    averageSignalStrength: c.averageSignalStrength || 0,
  }));
}

function mergeTowers(existing: CellTower[], incoming: CellTower[]): CellTower[] {
  const seen = new Set<string>();
  const result: CellTower[] = [];
  for (const t of existing) {
    const k = towerKey(t);
    if (!seen.has(k)) { seen.add(k); result.push(t); }
  }
  for (const t of incoming) {
    const k = towerKey(t);
    if (!seen.has(k)) { seen.add(k); result.push(t); }
  }
  return result;
}

// In-memory bounded cache
const memoryCache = new Map<string, { ts: number; data: CellTower[] }>();

function readMemCache(key: string): CellTower[] | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }
  return entry.data;
}

function writeMemCache(key: string, data: CellTower[]) {
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
  memoryCache.set(key, { ts: Date.now(), data });
}

function getLimitForZoom(zoom: number): number {
  if (zoom >= 16) return 2000;
  if (zoom >= 14) return 1000;
  if (zoom >= 12) return 500;
  return 200;
}

async function fetchBBox(bbox: BBox, limit: number, signal?: AbortSignal): Promise<{ towers: CellTower[]; meta: any }> {
  const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
  const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const fnUrl = `https://${projectId}.supabase.co/functions/v1/opencellid-proxy?latmin=${bbox.latmin}&latmax=${bbox.latmax}&lonmin=${bbox.lonmin}&lonmax=${bbox.lonmax}&mcc=630&limit=${limit}`;

  const res = await fetch(fnUrl, {
    headers: {
      "Authorization": `Bearer ${anonKey}`,
      "apikey": anonKey!,
    },
    signal,
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();

  // Don't throw on quota/cache errors — they still return data
  if (data.meta?.error && !data.meta?.rateLimited && !data.meta?.quotaExhausted && !data.meta?.fromCache) {
    throw new Error(data.meta.error);
  }

  return { towers: mapCells(data.cells || []), meta: data.meta || {} };
}

// ─── Hook ───

export function useCellTowers(enabled: boolean, viewportBBox?: BBox | null, zoom?: number) {
  const [towers, setTowers] = useState<CellTower[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const loadedBBoxesRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Clear towers when disabled to free memory
  useEffect(() => {
    if (!enabled) {
      setTowers([]);
      setError(null);
      setMeta(null);
      loadedBBoxesRef.current.clear();
    }
  }, [enabled]);

  // Viewport-driven progressive loading with debounce
  useEffect(() => {
    if (!enabled || !viewportBBox) return;

    const effectiveZoom = zoom ?? 12;
    if (effectiveZoom < MIN_ZOOM_FOR_TOWERS) {
      return;
    }

    const key = bboxKey(viewportBBox);
    if (loadedBBoxesRef.current.has(key)) return;

    // Cancel previous in-flight request
    abortRef.current?.abort();

    // Debounce viewport changes
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      // Check memory cache first
      const cached = readMemCache(key);
      if (cached?.length) {
        if (isMountedRef.current) {
          setTowers(prev => mergeTowers(prev, cached));
          loadedBBoxesRef.current.add(key);
        }
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);

      try {
        const limit = getLimitForZoom(effectiveZoom);
        const { towers: fetched, meta: fetchMeta } = await fetchBBox(viewportBBox, limit, controller.signal);
        if (!isMountedRef.current || controller.signal.aborted) return;

        if (fetched.length > 0) {
          setTowers(prev => {
            const merged = mergeTowers(prev, fetched);
            // Cap total towers in memory to prevent runaway growth
            if (merged.length > 8000) {
              return merged.slice(-6000);
            }
            return merged;
          });
          writeMemCache(key, fetched);
        }
        loadedBBoxesRef.current.add(key);
        setMeta(fetchMeta);
        if (fetchMeta?.error) setError(fetchMeta.error);
        else setError(null);
      } catch (err: any) {
        if (err.name === "AbortError") return;
        console.error("[useCellTowers] Viewport load error:", err);
        if (isMountedRef.current) {
          setError(err.message || "Erreur de chargement");
        }
      } finally {
        if (isMountedRef.current) setLoading(false);
      }
    }, DEBOUNCE_MS);
  }, [enabled, viewportBBox?.latmin, viewportBBox?.latmax, viewportBBox?.lonmin, viewportBBox?.lonmax, zoom]);

  const coverage = useCallback((lat: number, lng: number, radiusM = 500) => {
    return getCoverageAt(towers, lat, lng, radiusM);
  }, [towers]);

  return { towers, loading, error, towerCount: towers.length, coverage, meta };
}
