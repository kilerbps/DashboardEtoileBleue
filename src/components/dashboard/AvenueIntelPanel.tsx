/**
 * AvenueIntelPanel — Panneau d'intelligence tactique d'avenue
 * Résumé opérationnel, segments, corridor, accès, recommandations
 */

import { useState, useEffect } from "react";
import { Route, ChevronDown, ChevronUp, X, Activity, Building2, AlertTriangle, MapPin, Navigation, Shield, Flame, Hospital, Crosshair, Star, Clock, TrendingUp, Zap, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/ui/info-tip";
import { structureTypeLabels } from "@/types/models";
import type { AvenueAnalysisResult } from "@/hooks/useAvenueAnalysis";
import type { DispatchRecommendation } from "@/hooks/useDispatchRecommendation";

interface AvenueIntelPanelProps {
  analysis: AvenueAnalysisResult | null;
  dispatch: DispatchRecommendation | null;
  onClose: () => void;
  corridorWidth: number;
  onCorridorWidthChange: (w: number) => void;
  className?: string;
}

const RISK_CONFIG = {
  low: { label: "Faible", color: "text-success", bg: "bg-success/15", border: "border-success/30" },
  medium: { label: "Moyen", color: "text-warning", bg: "bg-warning/15", border: "border-warning/30" },
  high: { label: "Élevé", color: "text-destructive", bg: "bg-destructive/15", border: "border-destructive/30" },
};

const CORRIDOR_OPTIONS = [50, 100, 150];

const UNIT_TYPE_ICON: Record<string, typeof Shield> = {
  police: Shield,
  pompier: Flame,
  medical: Hospital,
};

const UNIT_TYPE_COLOR: Record<string, string> = {
  police: "text-warning",
  pompier: "text-destructive",
  medical: "text-primary",
};

function etaFromDistance(distanceM: number): number {
  return Math.round((distanceM / 1000) * 3.5 + 2);
}

function bedColorClass(beds?: number): string {
  if (beds == null || beds === 0) return "text-destructive";
  if (beds <= 5) return "text-warning";
  return "text-success";
}

export function AvenueIntelPanel({ analysis, dispatch, onClose, corridorWidth, onCorridorWidthChange, className }: AvenueIntelPanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [visible, setVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<"overview" | "corridor" | "dispatch">("overview");

  useEffect(() => {
    if (analysis) {
      const timer = setTimeout(() => setVisible(true), 100);
      return () => clearTimeout(timer);
    } else {
      setVisible(false);
    }
  }, [analysis]);

  if (!analysis) return null;

  const riskLevel = analysis.riskScore >= 0.7 ? "high" : analysis.riskScore >= 0.3 ? "medium" : "low";
  const risk = RISK_CONFIG[riskLevel];
  const criticalSegments = analysis.segments.filter(s => s.riskScore >= 0.7).length;

  return (
    <div
      className={cn(
        "absolute bottom-4 left-4 z-20 w-[340px] bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-2xl transition-all duration-500 overflow-hidden",
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-accent/30">
        <div className="flex items-center gap-2 min-w-0">
          <Route className="w-3.5 h-3.5 text-primary flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-foreground truncate">
              {analysis.name}
            </div>
            <div className="text-[8px] text-muted-foreground">
              {(analysis.totalLengthM / 1000).toFixed(1)}km · {analysis.orientation} · {analysis.segments.length} segments
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <div className={cn("px-1.5 py-0.5 rounded text-[8px] font-bold", risk.bg, risk.color, risk.border, "border")}>
            {risk.label}
          </div>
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
          {/* Summary */}
          <div className="px-3 py-2 border-b border-border">
            <p className="text-[10px] leading-relaxed text-foreground/90 italic">"{analysis.summary}"</p>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-border">
            {([["overview", "Vue d'ensemble"], ["corridor", "Corridor"], ["dispatch", "Dispatch"]] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={cn(
                  "flex-1 py-1.5 text-[9px] font-medium transition-colors",
                  activeTab === key ? "text-primary border-b-2 border-primary bg-primary/5" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="max-h-[280px] overflow-y-auto">
            {activeTab === "overview" && (
              <div className="p-3 space-y-3">
                {/* Hot axis stats */}
                <div>
                  <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                    <TrendingUp className="w-2.5 h-2.5" /> Axe Chaud
                    <InfoTip content="Analyse de la densité d'incidents sur cet axe routier. Les données proviennent de l'historique des interventions enregistrées." side="right" />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="rounded border border-border bg-accent/20 p-1.5 text-center">
                      <div className="text-[11px] font-bold text-foreground">{analysis.hotAxis.incidents7d}</div>
                      <div className="text-[7px] text-muted-foreground">7 jours</div>
                    </div>
                    <div className="rounded border border-border bg-accent/20 p-1.5 text-center">
                      <div className="text-[11px] font-bold text-foreground">{analysis.hotAxis.incidents30d}</div>
                      <div className="text-[7px] text-muted-foreground">30 jours</div>
                    </div>
                    <div className="rounded border border-border bg-accent/20 p-1.5 text-center">
                      <div className="text-[11px] font-bold text-primary">{analysis.hotAxis.peakHours[0] || "—"}</div>
                      <div className="text-[7px] text-muted-foreground">Pic</div>
                    </div>
                  </div>
                  <p className="text-[9px] text-muted-foreground mt-1 italic">{analysis.hotAxis.summary}</p>
                </div>

                {/* Critical segments */}
                {criticalSegments > 0 && (
                  <div>
                    <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                      <AlertTriangle className="w-2.5 h-2.5 text-destructive" /> Segments critiques
                    </div>
                    <div className="space-y-0.5">
                      {analysis.segments.filter(s => s.riskScore >= 0.5).slice(0, 5).map(seg => (
                        <div key={seg.index} className="flex items-center justify-between px-2 py-1 rounded bg-accent/30 text-[9px]">
                          <span className="text-foreground">Seg. {seg.index + 1}</span>
                          <div className="flex items-center gap-2">
                            <span className="text-muted-foreground">{seg.incidentCount} incid.</span>
                            <div className={cn(
                              "w-2 h-2 rounded-full",
                              seg.riskScore >= 0.7 ? "bg-destructive" : seg.riskScore >= 0.4 ? "bg-warning" : "bg-success"
                            )} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Access points */}
                <div>
                  <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                    <Navigation className="w-2.5 h-2.5" /> Points d'accès
                    <InfoTip content="Points d'entrée de l'axe routier. L'accès recommandé est le point le plus proche d'une unité disponible, permettant l'intervention la plus rapide." side="right" />
                  </div>
                  <div className="space-y-0.5">
                    {analysis.accessPoints.map((ap, i) => (
                      <div key={i} className={cn(
                        "flex items-center justify-between px-2 py-1.5 rounded text-[9px]",
                        ap.type === "recommended" ? "bg-primary/10 border border-primary/30" : "bg-accent/30"
                      )}>
                        <div className="flex items-center gap-1.5">
                          {ap.type === "recommended" ? <Star className="w-3 h-3 text-primary" /> : <MapPin className="w-3 h-3 text-muted-foreground" />}
                          <span className={cn("font-medium", ap.type === "recommended" ? "text-primary" : "text-foreground")}>
                            {ap.label}
                          </span>
                        </div>
                        {ap.nearestUnitEta && (
                          <span className="text-muted-foreground">
                            {ap.nearestUnitCallsign} · ~{ap.nearestUnitEta}min
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Intersections — with explanation */}
                {analysis.intersections.length > 0 && (
                  <div>
                    <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                      <Crosshair className="w-2.5 h-2.5" /> Nœuds d'intersection ({analysis.intersections.length})
                      <InfoTip content="Points où la rue change brusquement de direction (virage >30°). Ces virages ralentissent les véhicules d'urgence et réduisent la visibilité, ce qui augmente le temps d'intervention et le risque d'accident." side="right" />
                    </div>
                    <p className="text-[8px] text-muted-foreground mb-1.5">
                      Virages serrés détectés — peuvent ralentir les véhicules d'urgence et limiter la visibilité.
                    </p>
                    <div className="space-y-0.5">
                      {analysis.intersections.slice(0, 5).map((inter, idx) => {
                        const severity = inter.angleDeg >= 60 ? "fort" : "modéré";
                        const sevColor = inter.angleDeg >= 60 ? "text-destructive" : "text-warning";
                        const sevBg = inter.angleDeg >= 60 ? "bg-destructive/15" : "bg-warning/15";
                        return (
                          <div key={idx} className="flex items-center justify-between px-2 py-1 rounded bg-accent/30 text-[9px]">
                            <span className="text-foreground">Nœud {inter.index}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-muted-foreground">{inter.angleDeg}°</span>
                              <span className={cn("px-1 py-0.5 rounded text-[7px] font-semibold", sevBg, sevColor)}>
                                {severity}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "corridor" && (
              <div className="p-3 space-y-3">
                {/* Width toggle */}
                <div>
                  <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                    Largeur du corridor
                    <InfoTip content="Zone tampon autour de l'axe routier dans laquelle les ressources (unités, structures) sont comptabilisées. Augmenter la largeur inclut plus de ressources éloignées." side="right" />
                  </div>
                  <div className="flex gap-1">
                    {CORRIDOR_OPTIONS.map(w => (
                      <button
                        key={w}
                        onClick={() => onCorridorWidthChange(w)}
                        className={cn(
                          "flex-1 py-1.5 text-[10px] font-medium rounded transition-colors",
                          corridorWidth === w
                            ? "bg-primary text-primary-foreground"
                            : "bg-accent/50 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {w}m
                      </button>
                    ))}
                  </div>
                </div>

                {/* Resources in corridor */}
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded border border-border bg-accent/20 p-2 text-center">
                    <Activity className="w-3 h-3 mx-auto text-primary mb-1" />
                    <div className="text-[12px] font-bold text-foreground">{analysis.corridor.unitsInside.length}</div>
                    <div className="text-[7px] text-muted-foreground">Unités</div>
                  </div>
                  <div className="rounded border border-border bg-accent/20 p-2 text-center">
                    <Building2 className="w-3 h-3 mx-auto text-success mb-1" />
                    <div className="text-[12px] font-bold text-foreground">{analysis.corridor.structuresInside.length}</div>
                    <div className="text-[7px] text-muted-foreground">Structures</div>
                  </div>
                  <div className="rounded border border-border bg-accent/20 p-2 text-center">
                    <AlertTriangle className="w-3 h-3 mx-auto text-warning mb-1" />
                    <div className="text-[12px] font-bold text-foreground">{analysis.corridor.incidentsInside}</div>
                    <div className="text-[7px] text-muted-foreground">Incidents</div>
                  </div>
                </div>

                {/* Units list — enriched with type, ETA */}
                {analysis.corridor.unitsInside.length > 0 && (
                  <div>
                    <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1">Unités dans le corridor</div>
                    <div className="space-y-0.5">
                      {analysis.corridor.unitsInside.slice(0, 6).map(u => {
                        const Icon = UNIT_TYPE_ICON[u.type] || Activity;
                        const iconColor = UNIT_TYPE_COLOR[u.type] || "text-muted-foreground";
                        const eta = etaFromDistance(u.distance);
                        return (
                          <div key={u.id} className="flex items-center justify-between px-2 py-1 rounded bg-accent/30 text-[9px]">
                            <div className="flex items-center gap-1.5">
                              <Icon className={cn("w-2.5 h-2.5", iconColor)} />
                              <span className="font-mono font-medium text-foreground">{u.callsign}</span>
                              <span className="text-[7px] text-muted-foreground capitalize">{u.type}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-muted-foreground">{u.distance}m</span>
                              <span className="text-primary font-semibold flex items-center gap-0.5">
                                <Clock className="w-2 h-2" />~{eta}min
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Structures list — enriched with type, beds, ETA */}
                {analysis.corridor.structuresInside.length > 0 && (
                  <div>
                    <div className="text-[8px] uppercase tracking-widest text-muted-foreground font-semibold mb-1">Structures proches</div>
                    <div className="space-y-0.5">
                      {analysis.corridor.structuresInside.slice(0, 6).map(s => {
                        const eta = etaFromDistance(s.distance);
                        const typeLabel = structureTypeLabels[s.type] || s.type;
                        return (
                          <div key={s.id} className="flex items-center justify-between px-2 py-1.5 rounded bg-accent/30 text-[9px]">
                            <div className="min-w-0 flex-1">
                              <div className="text-foreground truncate font-medium">{s.name}</div>
                              <div className="text-[7px] text-muted-foreground">{typeLabel}</div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                              {s.availableBeds != null && (
                                <span className={cn("font-semibold", bedColorClass(s.availableBeds))}>
                                  🛏{s.availableBeds}
                                </span>
                              )}
                              <span className="text-muted-foreground">{s.distance}m</span>
                              <span className="text-primary flex items-center gap-0.5">
                                <Clock className="w-2 h-2" />~{eta}min
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "dispatch" && dispatch && (
              <div className="p-3 space-y-3">
                {/* Recommended unit */}
                {dispatch.recommendedUnit && (
                  <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5">
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Zap className="w-3 h-3 text-primary" />
                      <span className="text-[9px] uppercase tracking-wider font-semibold text-primary">Unité recommandée</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold font-mono text-foreground">{dispatch.recommendedUnit.callsign}</span>
                      <div className="flex items-center gap-2 text-[9px]">
                        <span className="text-muted-foreground">{dispatch.recommendedUnit.distance}km</span>
                        <span className="text-primary font-semibold flex items-center gap-0.5">
                          <Clock className="w-2.5 h-2.5" /> ~{dispatch.recommendedUnit.eta}min
                        </span>
                      </div>
                    </div>
                    <p className="text-[8px] text-muted-foreground mt-1">{dispatch.recommendedUnit.justification}</p>
                  </div>
                )}

                {!dispatch.recommendedUnit && (
                  <div className="rounded-md border border-border bg-accent/20 p-3 text-center">
                    <p className="text-[9px] text-muted-foreground">Aucune unité disponible à proximité</p>
                  </div>
                )}

                {/* Backup unit */}
                {dispatch.backupUnit && (
                  <div className="rounded-md border border-border bg-accent/20 p-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Activity className="w-2.5 h-2.5 text-muted-foreground" />
                        <span className="text-[9px] text-muted-foreground">Backup</span>
                        <span className="text-[10px] font-mono font-medium text-foreground">{dispatch.backupUnit.callsign}</span>
                      </div>
                      <span className="text-[9px] text-muted-foreground">~{dispatch.backupUnit.eta}min</span>
                    </div>
                  </div>
                )}

                {/* Recommended facility */}
                {dispatch.recommendedFacility && (
                  <div className={cn(
                    "rounded-md border p-2.5",
                    dispatch.recommendedFacility.rejection
                      ? "border-destructive/30 bg-destructive/5"
                      : "border-success/30 bg-success/5"
                  )}>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Building2 className="w-3 h-3 text-success" />
                      <span className="text-[9px] uppercase tracking-wider font-semibold text-foreground">Structure recommandée</span>
                    </div>
                    <div className="text-[10px] font-medium text-foreground">{dispatch.recommendedFacility.name}</div>
                    <div className="text-[7px] text-muted-foreground mb-0.5">
                      {structureTypeLabels[dispatch.recommendedFacility.type] || dispatch.recommendedFacility.type}
                    </div>
                    <div className="flex items-center gap-2 text-[9px] mt-0.5">
                      <span className="text-muted-foreground">{dispatch.recommendedFacility.distance}km</span>
                      {dispatch.recommendedFacility.availableBeds != null && (
                        <span className={cn("font-semibold", bedColorClass(dispatch.recommendedFacility.availableBeds))}>
                          🛏 {dispatch.recommendedFacility.availableBeds} lits
                        </span>
                      )}
                    </div>
                    {dispatch.recommendedFacility.rejection && (
                      <div className="text-[8px] text-destructive mt-1 font-medium">⚠ {dispatch.recommendedFacility.rejection}</div>
                    )}
                  </div>
                )}

                {/* Alternative facility */}
                {dispatch.alternativeFacility && (
                  <div className="rounded-md border border-border bg-accent/20 p-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[9px] text-muted-foreground">Alternative : </span>
                        <span className="text-[10px] font-medium text-foreground">{dispatch.alternativeFacility.name}</span>
                        <div className="text-[7px] text-muted-foreground">
                          {structureTypeLabels[dispatch.alternativeFacility.type] || dispatch.alternativeFacility.type}
                          {dispatch.alternativeFacility.availableBeds != null && (
                            <span className={cn(" ml-1 font-semibold", bedColorClass(dispatch.alternativeFacility.availableBeds))}>
                              · 🛏 {dispatch.alternativeFacility.availableBeds}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-[9px] text-warning">+{dispatch.alternativeFacility.extraTimeMin}min</span>
                    </div>
                  </div>
                )}

                {/* Global justification */}
                <div className="pt-2 border-t border-border">
                  <p className="text-[9px] text-muted-foreground italic">{dispatch.justification}</p>
                </div>
              </div>
            )}

            {activeTab === "dispatch" && !dispatch && (
              <div className="p-6 text-center">
                <div className="text-[10px] text-muted-foreground">Analyse en cours...</div>
              </div>
            )}
          </div>

          {/* Footer coordinates */}
          <div className="px-3 py-1.5 border-t border-border flex items-center gap-1.5">
            <MapPin className="w-2.5 h-2.5 text-muted-foreground" />
            <span className="text-[9px] font-mono text-muted-foreground">
              {analysis.coordinates[0]?.[1]?.toFixed(5)}°, {analysis.coordinates[0]?.[0]?.toFixed(5)}°
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
