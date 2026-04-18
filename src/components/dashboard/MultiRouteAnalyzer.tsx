/**
 * MultiRouteAnalyzer — Scoring et affichage multi-routes
 * Calcule un score composite pour chaque route et recommande la meilleure
 */

import { Car, Clock, Gauge, Star, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ScoredRoute {
  index: number;
  duration: number;
  distance: number;
  congestionLevel: string;
  score: number;
  recommended: boolean;
}

interface MultiRouteAnalyzerProps {
  routes: Array<{ duration: number; distance: number; congestionLevel: string }>;
  onSelectRoute: (index: number | null) => void;
  selectedIndex: number | null;
  onClose: () => void;
  visible: boolean;
  className?: string;
}

function computeScore(duration: number, congestionLevel: string): number {
  const fluidityMap: Record<string, number> = {
    low: 1, moderate: 0.7, heavy: 0.4, severe: 0.15,
  };
  const fluidity = fluidityMap[congestionLevel] ?? 0.5;
  // Inverse duration (shorter = better), scaled
  const durationScore = 1 / (1 + duration / 60);
  return Math.round(durationScore * fluidity * 100);
}

const CONGESTION_LABELS: Record<string, { label: string; color: string }> = {
  low: { label: "Fluide", color: "text-success" },
  moderate: { label: "Modéré", color: "text-warning" },
  heavy: { label: "Dense", color: "text-orange-500" },
  severe: { label: "Bloqué", color: "text-destructive" },
};

export function MultiRouteAnalyzer({ routes, onSelectRoute, selectedIndex, onClose, visible, className }: MultiRouteAnalyzerProps) {
  if (!visible || routes.length === 0) return null;

  const scored: ScoredRoute[] = routes.map((r, i) => ({
    index: i,
    duration: r.duration,
    distance: r.distance,
    congestionLevel: r.congestionLevel,
    score: computeScore(r.duration, r.congestionLevel),
    recommended: false,
  }));

  // Mark best route
  scored.sort((a, b) => b.score - a.score);
  if (scored.length > 0) scored[0].recommended = true;
  // Re-sort by original index for display
  scored.sort((a, b) => a.index - b.index);

  return (
    <div className={cn(
      "absolute top-16 right-14 z-20 w-64 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-2xl transition-all duration-500 animate-fade-in overflow-hidden",
      className,
    )}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-accent/30">
        <div className="flex items-center gap-1.5">
          <Car className="w-3.5 h-3.5 text-primary" />
          <span className="text-[9px] uppercase tracking-wider font-semibold text-foreground">
            Routes ({scored.length})
          </span>
        </div>
        <button onClick={onClose} className="p-0.5 hover:bg-accent rounded transition-colors">
          <X className="w-3 h-3 text-muted-foreground" />
        </button>
      </div>

      {/* Routes list */}
      <div className="divide-y divide-border">
        {scored.map(route => {
          const cong = CONGESTION_LABELS[route.congestionLevel] || CONGESTION_LABELS.moderate;
          const isSelected = selectedIndex === route.index;
          const mins = Math.ceil(route.duration / 60);
          const km = (route.distance / 1000).toFixed(1);

          return (
            <button
              key={route.index}
              onClick={() => onSelectRoute(isSelected ? null : route.index)}
              className={cn(
                "w-full px-3 py-2 text-left transition-all duration-200 hover:bg-accent/50",
                isSelected && "bg-primary/5 border-l-2 border-primary",
                route.recommended && !isSelected && "bg-success/5",
              )}
            >
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5">
                  {route.recommended && <Star className="w-3 h-3 text-warning fill-warning" />}
                  <span className="text-[10px] font-semibold text-foreground">
                    Route {route.index + 1}
                    {route.recommended && <span className="ml-1 text-[8px] text-success font-normal">(recommandée)</span>}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-accent/50">
                  <Gauge className="w-2.5 h-2.5 text-primary" />
                  <span className="text-[9px] font-bold text-primary">{route.score}</span>
                </div>
              </div>

              <div className="flex items-center gap-3 text-[9px]">
                <span className="flex items-center gap-0.5 text-muted-foreground">
                  <Clock className="w-2.5 h-2.5" /> {mins} min
                </span>
                <span className="text-muted-foreground">{km} km</span>
                <span className={cn("font-medium", cong.color)}>{cong.label}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
