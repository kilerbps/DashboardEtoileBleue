/**
 * RadarSearchBar — Barre de recherche intelligente pour le radar
 * Recherche par coordonnées, téléphone (+243), indicatif d'unité, structure,
 * et désormais avenues/rues/lieux via Mapbox Geocoding API
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { Search, X, MapPin, Phone, Radio, Loader2, Building2, Route, Landmark } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { CellTower } from "@/types/models";
import { getOperatorInfo, getCoverageAt, formatCoverageShort } from "@/hooks/useCellTowers";
import { cn } from "@/lib/utils";
import { useHealthZoneLookup } from "@/hooks/useZones";
import type { Unit } from "@/types/models";

export interface PlaceGeometry {
  type: "avenue" | "building";
  coordinates: [number, number][];
  polygon?: [number, number][][]; // Building footprint rings
  bearing?: number;
  placeName?: string;
  placeCategory?: string;
  fullAddress?: string;
}

export interface SearchResult {
  type: "coordinates" | "phone" | "callsign" | "structure" | "place" | "cellTower";
  placeSubtype?: "avenue" | "building";
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
  targetType?: "unit" | "citizen" | "structure" | "sos" | "coordinates" | "place";
  targetId?: string;
  placeGeometry?: PlaceGeometry;
}

interface RadarSearchBarProps {
  units: Unit[];
  cellTowers?: CellTower[];
  onFlyTo: (lng: number, lat: number, zoom?: number, targetType?: string, targetId?: string, targetLabel?: string, targetSublabel?: string, placeGeometry?: PlaceGeometry) => void;
}

const COORD_REGEX = /^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/;
const PHONE_REGEX = /^[+]?\d[\d\s()\-]{5,}$/;
const CELLID_REGEX = /^(\d{3})-(\d{1,3})-(\d+)-(\d+)$/; // MCC-MNC-LAC-CID
const OPERATOR_NAMES = ["vodacom", "airtel", "orange", "tigo", "africell"];

function normalizePhone(raw: string): string {
  return raw.replace(/[\s()\-]/g, "");
}

const TYPE_STYLES: Record<string, { bg: string; text: string }> = {
  coordinates: { bg: "bg-primary/15", text: "text-primary" },
  phone: { bg: "bg-success/15", text: "text-success" },
  callsign: { bg: "bg-warning/15", text: "text-warning" },
  structure: { bg: "bg-medical/15", text: "text-medical" },
  place: { bg: "bg-primary/15", text: "text-primary" },
  cellTower: { bg: "bg-warning/15", text: "text-warning" },
};

export function RadarSearchBar({ units, cellTowers = [], onFlyTo }: RadarSearchBarProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  const { getHealthZone } = useHealthZoneLookup();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  /** Cascade position lookup for a user: active_rescuers → call_history → incidents */
  const findUserPosition = useCallback(async (userId: string | null, phone: string | null): Promise<{ lat: number; lng: number; source: string } | null> => {
    if (userId) {
      const { data: rescuer } = await supabase
        .from("active_rescuers")
        .select("lat, lng")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (rescuer) return { lat: rescuer.lat, lng: rescuer.lng, source: "live" };
    }
    if (phone) {
      const norm = normalizePhone(phone);
      const { data: call } = await supabase
        .from("call_history")
        .select("caller_lat, caller_lng")
        .or(`caller_phone.ilike.%${norm}%,caller_phone.ilike.%${phone}%`)
        .not("caller_lat", "is", null)
        .not("caller_lng", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (call?.caller_lat && call?.caller_lng) return { lat: call.caller_lat, lng: call.caller_lng, source: "appel" };
    }
    if (phone) {
      const norm = normalizePhone(phone);
      const { data: incident } = await supabase
        .from("incidents")
        .select("location_lat, location_lng")
        .or(`caller_phone.ilike.%${norm}%,caller_phone.ilike.%${phone}%`)
        .not("location_lat", "is", null)
        .not("location_lng", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (incident?.location_lat && incident?.location_lng) return { lat: incident.location_lat, lng: incident.location_lng, source: "incident" };
    }
    return null;
  }, []);

  /** Nominatim (OpenStreetMap) search for avenues, streets, buildings, POIs in Kinshasa */
  const searchNominatimPlaces = useCallback(async (q: string): Promise<SearchResult[]> => {
    const found: SearchResult[] = [];
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q + " kinshasa")}&format=json&limit=5&polygon_geojson=1&addressdetails=1&countrycodes=cd&viewbox=15.1,-4.1,15.6,-4.55&bounded=1`;
      const res = await fetch(url, { headers: { "Accept-Language": "fr" } });
      if (!res.ok) return found;
      const data = await res.json();

      for (const item of data) {
        const lat = parseFloat(item.lat);
        const lng = parseFloat(item.lon);
        if (isNaN(lat) || isNaN(lng)) continue;

        const displayName: string = item.display_name || "";
        const nameParts = displayName.split(",");
        const shortName = item.name || nameParts[0]?.trim() || displayName;
        const sublabel = nameParts.slice(1, 3).map((s: string) => s.trim()).join(", ");
        const osmClass: string = item.class || "";
        const osmType: string = item.type || "";

        const isStreet = osmClass === "highway" || osmType === "street" || osmType === "road" || osmType === "avenue";

        if (isStreet) {
          // Extract real geometry from geojson if available
          let coords: [number, number][] = [[lng, lat]];
          if (item.geojson) {
            if (item.geojson.type === "LineString" && item.geojson.coordinates?.length > 1) {
              coords = item.geojson.coordinates;
            } else if (item.geojson.type === "MultiLineString" && item.geojson.coordinates?.length > 0) {
              coords = item.geojson.coordinates.flat();
            }
          }

          // Calculate bearing from first to last coordinate
          let bearing: number | undefined;
          if (coords.length >= 2) {
            const [x1, y1] = coords[0];
            const [x2, y2] = coords[coords.length - 1];
            bearing = Math.atan2(x2 - x1, y2 - y1) * (180 / Math.PI);
          }

          found.push({
            type: "place",
            placeSubtype: "avenue",
            label: shortName,
            sublabel,
            lat, lng,
            targetType: "place",
            placeGeometry: {
              type: "avenue",
              coordinates: coords,
              bearing,
              placeName: shortName,
              fullAddress: displayName,
            },
          });
        } else {
          // Building / POI / Place — extract polygon if available
          const category = osmType.replace(/_/g, " ");
          let polygon: [number, number][][] | undefined;
          if (item.geojson) {
            if (item.geojson.type === "Polygon" && item.geojson.coordinates?.length > 0) {
              polygon = item.geojson.coordinates;
            } else if (item.geojson.type === "MultiPolygon" && item.geojson.coordinates?.length > 0) {
              // Flatten multi-polygon to first polygon
              polygon = item.geojson.coordinates[0];
            }
          }
          found.push({
            type: "place",
            placeSubtype: "building",
            label: shortName,
            sublabel: category ? `${category} · ${sublabel}` : sublabel,
            lat, lng,
            targetType: "place",
            placeGeometry: {
              type: "building",
              coordinates: [[lng, lat]],
              polygon,
              placeName: shortName,
              placeCategory: category,
              fullAddress: displayName,
            },
          });
        }
      }
    } catch { /* ignore geocoding errors */ }
    return found;
  }, []);

  const search = useCallback(async (q: string) => {
    if (!q.trim()) { setResults([]); return; }

    const found: SearchResult[] = [];

    // 1. Coordinate match
    const coordMatch = q.trim().match(COORD_REGEX);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lng = parseFloat(coordMatch[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        found.push({ type: "coordinates", label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, sublabel: "Aller à cette position", lat, lng, targetType: "coordinates" });
      }
    }

    // 2. Callsign match (local)
    const qLower = q.toLowerCase();
    units.filter(u => u.callsign.toLowerCase().includes(qLower) && u.lat !== 0 && u.lng !== 0).slice(0, 3).forEach(u => {
      found.push({ type: "callsign", label: u.callsign, sublabel: `${u.agentName} · ${u.type}`, lat: u.lat, lng: u.lng, targetType: "unit", targetId: u.id });
    });

    // 3. Phone search (DB) with cascading position
    const normalized = normalizePhone(q.trim());
    const isPhoneLike = PHONE_REGEX.test(q.trim()) && !coordMatch;

    if (isPhoneLike) {
      setLoading(true);
      try {
        const { data: users } = await supabase
          .from("users_directory")
          .select("id, first_name, last_name, phone, auth_user_id")
          .or(`phone.ilike.%${normalized}%,phone.ilike.%${q.trim()}%`)
          .limit(5);

        if (users?.length) {
          for (const user of users) {
            const pos = await findUserPosition(user.auth_user_id, user.phone);
            if (pos) {
              found.push({
                type: "phone",
                label: `${user.first_name} ${user.last_name}`,
                sublabel: `${user.phone || ""} · ${pos.source === "live" ? "🟢 Live" : pos.source === "appel" ? "📞 Dernier appel" : "📍 Dernier incident"}`,
                lat: pos.lat, lng: pos.lng,
                targetType: "citizen", targetId: user.id,
              });
            } else {
              found.push({
                type: "phone",
                label: `${user.first_name} ${user.last_name}`,
                sublabel: `${user.phone || ""} · Pas de position`,
                lat: 0, lng: 0,
                targetType: "citizen", targetId: user.id,
              });
            }
          }
        }

        const { data: structs } = await supabase
          .from("health_structures")
          .select("id, name, type, phone, lat, lng")
          .or(`phone.ilike.%${normalized}%,phone.ilike.%${q.trim()}%`)
          .limit(5);

        if (structs?.length) {
          for (const s of structs) {
            if (s.lat && s.lng) {
              found.push({
                type: "structure", label: s.name,
                sublabel: `${s.type} · ${s.phone}`,
                lat: s.lat, lng: s.lng,
                targetType: "structure", targetId: s.id,
              });
            }
          }
        }

        if (found.filter(f => f.type === "phone" || f.type === "structure").length === 0) {
          const { data: calls } = await supabase
            .from("call_history")
            .select("caller_name, caller_phone, caller_lat, caller_lng")
            .ilike("caller_phone", `%${normalized}%`)
            .not("caller_lat", "is", null)
            .not("caller_lng", "is", null)
            .order("created_at", { ascending: false })
            .limit(3);

          if (calls?.length) {
            for (const call of calls) {
              if (call.caller_lat && call.caller_lng) {
                found.push({
                  type: "phone",
                  label: call.caller_name || "Inconnu",
                  sublabel: `${call.caller_phone} · Dernier appel`,
                  lat: call.caller_lat, lng: call.caller_lng,
                });
              }
            }
          }
        }
      } catch { /* ignore */ }
      setLoading(false);
    }

    // 4. Cell-ID match (MCC-MNC-LAC-CID) — local search in cellTowers
    const cellIdMatch = q.trim().match(CELLID_REGEX);
    if (cellIdMatch && cellTowers.length) {
      const [, mcc, mnc, lac, cid] = cellIdMatch.map(Number);
      const matched = cellTowers.filter(t => t.mcc === mcc && t.mnc === mnc && t.lac === lac && t.cellid === cid);
      for (const t of matched) {
        const op = getOperatorInfo(t.mnc);
        found.push({
          type: "cellTower",
          label: `Cell ${t.cellid}`,
          sublabel: `${op.name} · ${t.radio} · ${t.range}m`,
          lat: t.lat, lng: t.lng,
          targetType: "place",
        });
      }
    }

    // 4b. Operator name search — show towers of that operator
    const operatorMatch = OPERATOR_NAMES.find(op => qLower.includes(op));
    if (operatorMatch && cellTowers.length && !isPhoneLike && !coordMatch && !cellIdMatch) {
      const matchedTowers = cellTowers.filter(t => {
        const op = getOperatorInfo(t.mnc);
        return op.name.toLowerCase() === operatorMatch;
      }).slice(0, 8);
      for (const t of matchedTowers) {
        const op = getOperatorInfo(t.mnc);
        found.push({
          type: "cellTower",
          label: `${op.name} · ${t.radio}`,
          sublabel: `Cell ${t.cellid} · Couverture ${t.range}m`,
          lat: t.lat, lng: t.lng,
          targetType: "place",
        });
      }
    }

    // 5. Geographic search (Nominatim) — if not phone/coords/cellid and query long enough
    if (!isPhoneLike && !coordMatch && !cellIdMatch && !operatorMatch && q.trim().length >= 3) {
      setLoading(true);
      const placeResults = await searchNominatimPlaces(q.trim());
      found.push(...placeResults);
      setLoading(false);
    }

    // Enrich all results with health zone + network coverage info
    for (const r of found) {
      if (r.lat && r.lng && r.lat !== 0 && r.lng !== 0) {
        const hz = getHealthZone(r.lat, r.lng);
        if (hz) {
          const zsLabel = `ZS ${hz.zone_sante}`;
          r.sublabel = r.sublabel ? `${r.sublabel} · ${zsLabel}` : zsLabel;
        }
        // Add network coverage info
        if (cellTowers.length > 0) {
          const covStr = formatCoverageShort(getCoverageAt(cellTowers, r.lat, r.lng, 500));
          if (covStr) {
            r.sublabel = r.sublabel ? `${r.sublabel} · ${covStr}` : covStr;
          }
        }
      }
    }

    setResults(found);
    if (found.length > 0) setOpen(true);
  }, [units, cellTowers, findUserPosition, searchNominatimPlaces]);

  const handleInputChange = (val: string) => {
    setQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(val), 400);
  };

  const handleSelect = (result: SearchResult) => {
    if (result.lat === 0 && result.lng === 0) {
      setOpen(false);
      return;
    }
    onFlyTo(result.lng, result.lat, result.type === "place" ? (result.placeSubtype === "building" ? 18 : 16) : 16, result.targetType, result.targetId, result.label, result.sublabel, result.placeGeometry);
    setOpen(false);
  };

  const handleClear = () => {
    setQuery("");
    setResults([]);
    setOpen(false);
    inputRef.current?.focus();
  };

  const iconMap: Record<string, typeof MapPin> = {
    coordinates: MapPin, phone: Phone, callsign: Radio, structure: Building2, place: Route, cellTower: Radio,
  };
  const typeLabels: Record<string, string> = {
    coordinates: "GPS", phone: "Tél", callsign: "Unité", structure: "Structure", place: "Lieu", cellTower: "ANTENNE",
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center bg-card/90 backdrop-blur-sm border border-border rounded h-8 px-2.5 gap-2 w-72">
        {loading ? (
          <Loader2 className="w-3.5 h-3.5 text-muted-foreground animate-spin flex-shrink-0" />
        ) : (
          <Search className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={e => handleInputChange(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder="Avenue, +243, GPS, indicatif..."
          className="flex-1 min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 outline-none font-mono"
        />
        {query && (
          <button onClick={handleClear} className="flex-shrink-0 p-0.5 hover:bg-accent rounded transition-colors">
            <X className="w-3 h-3 text-muted-foreground" />
          </button>
        )}
      </div>

      {open && results.length > 0 && (
        <div className="absolute top-full left-0 mt-1 w-80 bg-card border border-border rounded shadow-lg z-30 overflow-hidden max-h-64 overflow-y-auto">
          {results.map((r, i) => {
            const Icon = r.type === "place" ? (r.placeSubtype === "avenue" ? Route : Landmark) : iconMap[r.type];
            const style = TYPE_STYLES[r.type] || TYPE_STYLES.phone;
            const hasPosition = r.lat !== 0 || r.lng !== 0;
            const badgeLabel = r.type === "place" ? (r.placeSubtype === "avenue" ? "AVENUE" : "LIEU") : typeLabels[r.type];
            return (
              <button
                key={i}
                onClick={() => handleSelect(r)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-accent/50 transition-colors text-left border-b border-border/30 last:border-0",
                  !hasPosition && "opacity-50"
                )}
              >
                <div className={cn("w-6 h-6 rounded flex items-center justify-center flex-shrink-0", style.bg)}>
                  <Icon className={cn("w-3.5 h-3.5", style.text)} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-foreground truncate max-w-[200px]">{r.label}</div>
                  {r.sublabel && <div className="text-[10px] text-muted-foreground truncate max-w-[200px]">{r.sublabel}</div>}
                </div>
                <span className={cn("text-[9px] px-1.5 py-0.5 rounded font-semibold uppercase flex-shrink-0", style.bg, style.text)}>
                  {badgeLabel}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
