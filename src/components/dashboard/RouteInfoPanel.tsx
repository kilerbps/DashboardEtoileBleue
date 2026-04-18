/**
 * RouteInfoPanel — Panneau flottant draggable affichant ETA/distance en haut de l'écran
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { X, Navigation, Clock, Route, AlertTriangle, GripVertical, Car, Footprints, Minus, Maximize2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface RouteResult {
  duration: number; // seconds
  distance: number; // meters
  label: string;
  alternativesCount: number;
  congestionLevel: "low" | "moderate" | "heavy" | "severe";
  congestionPercent: { low: number; moderate: number; heavy: number; severe: number };
  alternatives: Array<{ duration: number; distance: number; congestionLevel: string }>;
  walkingDuration?: number; // seconds
  walkingDistance?: number; // meters
}

interface RouteInfoPanelProps {
  result: RouteResult;
  onClose: () => void;
  onSelectAlternative?: (index: number) => void;
  selectedAlternativeIndex?: number | null;
  initialPos?: { x: number; y: number } | null;
  onPosChange?: (pos: { x: number; y: number }) => void;
}

const CONGESTION_COLORS: Record<string, string> = {
  low: "text-success",
  moderate: "text-warning",
  heavy: "text-[hsl(25,95%,53%)]",
  severe: "text-destructive",
};

const CONGESTION_LABELS: Record<string, string> = {
  low: "Fluide",
  moderate: "Modéré",
  heavy: "Dense",
  severe: "Critique",
};

export function RouteInfoPanel({ result, onClose, onSelectAlternative, selectedAlternativeIndex, initialPos, onPosChange }: RouteInfoPanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(initialPos || { x: Math.max(16, window.innerWidth - 330), y: 60 });

  const updatePos = useCallback((newPos: { x: number; y: number }) => {
    setPos(newPos);
    onPosChange?.(newPos);
  }, [onPosChange]);
  const dragging = useRef(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    dragOffset.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
  }, [pos]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      updatePos({
        x: Math.max(0, Math.min(window.innerWidth - 100, e.clientX - dragOffset.current.x)),
        y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - dragOffset.current.y)),
      });
    };
    const onUp = () => { dragging.current = false; document.body.style.cursor = ""; document.body.style.userSelect = ""; };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
  }, []);

  const durationMin = Math.round(result.duration / 60);
  const distanceKm = (result.distance / 1000).toFixed(1);
  const walkingMin = result.walkingDuration != null ? Math.round(result.walkingDuration / 60) : null;
  const walkingKm = result.walkingDistance != null ? (result.walkingDistance / 1000).toFixed(1) : null;

  return (
    <div
      className="fixed z-40 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-2xl overflow-hidden"
      style={{
        left: pos.x, top: pos.y, width: 300,
        animation: "terminal-slide-up 0.4s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 h-9 border-b border-border cursor-grab active:cursor-grabbing select-none"
        onMouseDown={onDragStart}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Navigation className="w-3 h-3 text-primary animate-pulse flex-shrink-0" />
          <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-foreground truncate">
            Itinéraire → {result.label}
          </span>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <GripVertical className="w-3 h-3 text-muted-foreground/40" />
          <button onClick={() => setMinimized(m => !m)} className="p-1 hover:bg-accent rounded text-muted-foreground hover:text-foreground">
            {minimized ? <Maximize2 className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
          </button>
          <button onClick={onClose} className="p-1 hover:bg-accent rounded text-muted-foreground hover:text-foreground">
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {!minimized && (
      <div className="px-3 py-2.5">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground mb-0.5">Durée</div>
            <div className="text-lg font-mono font-bold text-foreground leading-none">{durationMin}</div>
            <div className="text-[9px] text-muted-foreground">min</div>
          </div>
          <div>
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground mb-0.5">Distance</div>
            <div className="text-lg font-mono font-bold text-foreground leading-none">{distanceKm}</div>
            <div className="text-[9px] text-muted-foreground">km</div>
          </div>
          <div>
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground mb-0.5">Trafic</div>
            <div className={cn("text-sm font-bold leading-none", CONGESTION_COLORS[result.congestionLevel])}>
              {CONGESTION_LABELS[result.congestionLevel]}
            </div>
            <div className="flex gap-0.5 mt-1">
              {(["low", "moderate", "heavy", "severe"] as const).map(level => (
                <div
                  key={level}
                  className="h-1 rounded-full flex-1"
                  style={{
                    backgroundColor: result.congestionPercent[level] > 0
                      ? level === "low" ? "hsl(var(--success))" : level === "moderate" ? "hsl(var(--warning))" : level === "heavy" ? "hsl(25, 95%, 53%)" : "hsl(var(--destructive))"
                      : "hsl(var(--muted))",
                    opacity: result.congestionPercent[level] > 0 ? Math.max(0.3, result.congestionPercent[level] / 100) : 0.15,
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Comparative: voiture vs piéton */}
        <div className="mt-2.5 pt-2 border-t border-border">
          <div className="text-[8px] uppercase tracking-wider text-muted-foreground mb-1.5">Comparaison modes</div>
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2 py-1 bg-accent/30 rounded text-[10px]">
              <div className="flex items-center gap-1.5">
                <Car className="w-3 h-3 text-primary" />
                <span className="font-semibold text-foreground">Voiture</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-foreground">{durationMin} min</span>
                <span className="text-muted-foreground">{distanceKm} km</span>
                <span className={cn("text-[8px] font-bold", CONGESTION_COLORS[result.congestionLevel])}>
                  {CONGESTION_LABELS[result.congestionLevel]}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between px-2 py-1 bg-accent/30 rounded text-[10px]">
              <div className="flex items-center gap-1.5">
                <Footprints className="w-3 h-3 text-primary" />
                <span className="font-semibold text-foreground">À pied</span>
              </div>
              {walkingMin != null && walkingKm != null ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-foreground">{walkingMin} min</span>
                  <span className="text-muted-foreground">{walkingKm} km</span>
                </div>
              ) : (
                <span className="text-muted-foreground italic text-[9px]">Calcul…</span>
              )}
            </div>
          </div>
        </div>

        {/* Alternatives */}
        {result.alternatives.length > 0 && (
          <div className="mt-2.5 pt-2 border-t border-border">
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground mb-1">
              {result.alternatives.length} alternative{result.alternatives.length > 1 ? "s" : ""}
            </div>
            <div className="space-y-1">
              {result.alternatives.map((alt, i) => {
                const isActive = selectedAlternativeIndex === i;
                return (
                  <button
                    key={i}
                    onClick={() => onSelectAlternative?.(isActive ? -1 : i)}
                    className={cn(
                      "w-full flex items-center justify-between px-2 py-1 text-[10px] rounded transition-colors",
                      isActive
                        ? "bg-primary/20 border border-primary/40 text-primary"
                        : "bg-accent/30 hover:bg-accent/60"
                    )}
                  >
                    <span className={isActive ? "font-bold text-primary" : "text-muted-foreground"}>
                      Route {i + 2} {isActive ? "✓" : ""}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-foreground">{Math.round(alt.duration / 60)} min</span>
                      <span className="text-muted-foreground">{(alt.distance / 1000).toFixed(1)} km</span>
                      <span className={cn("text-[8px] font-bold", CONGESTION_COLORS[alt.congestionLevel] || "text-muted-foreground")}>
                        {CONGESTION_LABELS[alt.congestionLevel] || alt.congestionLevel}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      )}

      {minimized && (
        <div className="px-3 py-1.5 flex items-center gap-3 text-[10px]">
          <span className="font-mono font-bold text-foreground">{Math.round(result.duration / 60)} min</span>
          <span className="text-muted-foreground">{(result.distance / 1000).toFixed(1)} km</span>
          <span className={cn("font-bold text-[9px]", CONGESTION_COLORS[result.congestionLevel])}>
            {CONGESTION_LABELS[result.congestionLevel]}
          </span>
        </div>
      )}
    </div>
  );
}
