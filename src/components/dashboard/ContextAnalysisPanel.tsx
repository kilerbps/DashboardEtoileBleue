/**
 * ContextAnalysisPanel — Panneau de résumé d'intelligence contextuelle
 * Affiche le résumé opérationnel après analyse d'un point GPS
 */

import { useState, useEffect, useRef } from "react";
import { Radar, ChevronDown, ChevronUp, Activity, Building2, AlertTriangle, MapPin, X, Stethoscope } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ContextAnalysisResult } from "@/hooks/useContextAnalysis";

interface ContextAnalysisPanelProps {
  analysis: ContextAnalysisResult | null;
  onClose: () => void;
  className?: string;
}

const DENSITY_CONFIG = {
  faible: { label: "Faible", color: "text-success", bg: "bg-success/15", border: "border-success/30" },
  moyenne: { label: "Moyenne", color: "text-warning", bg: "bg-warning/15", border: "border-warning/30" },
  forte: { label: "Forte", color: "text-destructive", bg: "bg-destructive/15", border: "border-destructive/30" },
};

export function ContextAnalysisPanel({ analysis, onClose, className }: ContextAnalysisPanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (analysis) {
      const timer = setTimeout(() => setVisible(true), 100);
      return () => clearTimeout(timer);
    } else {
      setVisible(false);
    }
  }, [analysis]);

  if (!analysis) return null;

  const density = DENSITY_CONFIG[analysis.incidentDensity];

  return (
    <div
      ref={panelRef}
      className={cn(
        "absolute bottom-4 left-4 z-20 w-80 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-2xl transition-all duration-500 overflow-hidden",
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-accent/30">
        <div className="flex items-center gap-2">
          <Radar className="w-3.5 h-3.5 text-primary animate-pulse" />
          <span className="text-[10px] uppercase tracking-wider font-semibold text-foreground">
            Analyse Contextuelle
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setMinimized(!minimized)} className="p-0.5 hover:bg-accent rounded transition-colors">
            {minimized ? <ChevronUp className="w-3 h-3 text-muted-foreground" /> : <ChevronDown className="w-3 h-3 text-muted-foreground" />}
          </button>
          <button onClick={onClose} className="p-0.5 hover:bg-accent rounded transition-colors">
            <X className="w-3 h-3 text-muted-foreground" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="animate-fade-in">
          {/* Summary phrase */}
          <div className="px-3 py-2.5 border-b border-border">
            <p className="text-[11px] leading-relaxed text-foreground/90 italic">
              "{analysis.summary}"
            </p>
          </div>

          {/* Zone grid */}
          <div className="px-3 py-2 border-b border-border">
            <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-2">
              Ressources par zone
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {analysis.zones.map((zone, i) => {
                const colors = [
                  "border-success/40 bg-success/5",
                  "border-warning/40 bg-warning/5",
                  "border-orange-500/40 bg-orange-500/5",
                ];
                return (
                  <div key={zone.radius} className={cn("rounded-md border p-2 text-center", colors[i])}>
                    <div className="text-[9px] font-bold text-foreground mb-1.5">{zone.radius} km</div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-center gap-1">
                        <Activity className="w-2.5 h-2.5 text-primary" />
                        <span className="text-[10px] font-semibold text-foreground">{zone.units.total}</span>
                        <span className="text-[8px] text-muted-foreground">unités</span>
                      </div>
                      <div className="flex items-center justify-center gap-1">
                        <Building2 className="w-2.5 h-2.5 text-success" />
                        <span className="text-[10px] font-semibold text-foreground">{zone.structures.total}</span>
                        <span className="text-[8px] text-muted-foreground">struct.</span>
                      </div>
                      <div className="flex items-center justify-center gap-1">
                        <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                        <span className="text-[10px] font-semibold text-foreground">{zone.incidents}</span>
                        <span className="text-[8px] text-muted-foreground">incid.</span>
                      </div>
                    </div>
                    {/* Unit type breakdown */}
                    <div className="mt-1.5 pt-1 border-t border-border/50">
                      <div className="flex justify-center gap-1.5 text-[7px]">
                        {zone.units.medical > 0 && <span className="text-medical font-medium">🏥{zone.units.medical}</span>}
                        {zone.units.police > 0 && <span className="text-police font-medium">🛡{zone.units.police}</span>}
                        {zone.units.pompier > 0 && <span className="text-pompier font-medium">🔥{zone.units.pompier}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom row: density + health zone */}
          <div className="px-3 py-2 flex items-start gap-2">
            {/* Density badge */}
            <div className={cn("flex-1 rounded-md border px-2 py-1.5", density.bg, density.border)}>
              <div className="text-[7px] uppercase tracking-widest text-muted-foreground mb-0.5">Densité incidents</div>
              <div className={cn("text-[11px] font-bold", density.color)}>{density.label}</div>
              <div className="text-[8px] text-muted-foreground">{analysis.totalIncidentsNearby} dans 10 km</div>
            </div>

            {/* Health zone */}
            {analysis.healthZone && (
              <div className="flex-1 rounded-md border border-border bg-accent/20 px-2 py-1.5">
                <div className="text-[7px] uppercase tracking-widest text-muted-foreground mb-0.5 flex items-center gap-1">
                  <Stethoscope className="w-2.5 h-2.5" /> Zone Santé
                </div>
                <div className="text-[10px] font-bold text-foreground">{analysis.healthZone.zone_sante}</div>
                <div className="text-[8px] text-muted-foreground">Pop. {analysis.healthZone.population.toLocaleString("fr-FR")}</div>
              </div>
            )}
          </div>

          {/* Coordinates */}
          <div className="px-3 py-1.5 border-t border-border flex items-center gap-1.5">
            <MapPin className="w-2.5 h-2.5 text-muted-foreground" />
            <span className="text-[9px] font-mono text-muted-foreground">
              {analysis.lat.toFixed(5)}°, {analysis.lng.toFixed(5)}°
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
