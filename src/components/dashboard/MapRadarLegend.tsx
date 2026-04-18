/**
 * MapRadarLegend — Légende interactive et repliable pour la carte radar
 * Explique en langage clair chaque élément visuel de la carte.
 */

import { useState } from "react";
import { Layers, ChevronDown, ChevronUp } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";

interface MapRadarLegendProps {
  layers: {
    units: boolean;
    sos: boolean;
    structures: boolean;
    signalements?: boolean;
    rescuers?: boolean;
    heatmap?: boolean;
    sectors?: boolean;
    healthZones?: boolean;
  };
  hasAvenueAnalysis: boolean;
  hasRoute: boolean;
  isOpen: boolean;
  onToggle: () => void;
}

/* ── Petit helper pour les pastilles couleur ── */
const Dot = ({ color, pulse, className = "" }: { color: string; pulse?: boolean; className?: string }) => (
  <span
    className={`inline-block w-3 h-3 rounded-full shrink-0 ${pulse ? "animate-pulse" : ""} ${className}`}
    style={{ background: color }}
  />
);

const Line = ({ color, dashed }: { color: string; dashed?: boolean }) => (
  <span
    className="inline-block w-5 h-[3px] rounded-full shrink-0"
    style={{
      background: color,
      ...(dashed ? { backgroundImage: `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 8px)`, background: "transparent" } : {}),
    }}
  />
);

const DashedLine = ({ color }: { color: string }) => (
  <svg width="20" height="4" className="shrink-0">
    <line x1="0" y1="2" x2="20" y2="2" stroke={color} strokeWidth="3" strokeDasharray="4 3" strokeLinecap="round" />
  </svg>
);

const Triangle = ({ color }: { color: string }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" className="shrink-0">
    <polygon points="6,1 11,11 1,11" fill={color} />
  </svg>
);

const Square = ({ color }: { color: string }) => (
  <span className="inline-block w-3 h-3 rounded-sm shrink-0" style={{ background: color }} />
);

/* ── Section repliable ── */
const LegendSection = ({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex items-center justify-between w-full py-1 group cursor-pointer">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</span>
        {open ? <ChevronUp className="w-3 h-3 text-muted-foreground" /> : <ChevronDown className="w-3 h-3 text-muted-foreground" />}
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-1 pb-2">{children}</CollapsibleContent>
    </Collapsible>
  );
};

const Item = ({ icon, label }: { icon: React.ReactNode; label: string }) => (
  <div className="flex items-center gap-2 pl-0.5">
    {icon}
    <span className="text-[10px] text-foreground leading-tight">{label}</span>
  </div>
);

export function MapRadarLegend({ layers, hasAvenueAnalysis, hasRoute, isOpen, onToggle }: MapRadarLegendProps) {
  const showResources = layers.units || layers.sos || layers.structures || layers.rescuers;
  const showSignalements = !!layers.signalements;
  const showZones = !!layers.sectors || !!layers.healthZones;

  if (!isOpen) {
    return (
      <button
        onClick={onToggle}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-card/90 backdrop-blur-sm border border-border shadow-md hover:bg-accent transition-colors text-foreground"
      >
        <Layers className="w-3.5 h-3.5" />
        <span className="text-[10px] font-medium">Légende</span>
      </button>
    );
  }

  return (
    <div className="animate-fade-in rounded-lg bg-card/90 backdrop-blur-sm border border-border shadow-md w-56">
      {/* Header */}
      <button
        onClick={onToggle}
        className="flex items-center justify-between w-full px-3 py-2 border-b border-border cursor-pointer hover:bg-accent/50 transition-colors rounded-t-lg"
      >
        <div className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-primary" />
          <span className="text-[11px] font-semibold text-foreground">Légende de la carte</span>
        </div>
        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
      </button>

      <ScrollArea className="max-h-72 px-3 py-2">
        <div className="space-y-1">

          {/* ── Ressources ── */}
          {showResources && (
            <LegendSection title="Ressources">
              {layers.units && (
                <>
                  <Item icon={<Triangle color="hsl(214, 84%, 56%)" />} label="Unité de police en service" />
                  <Item icon={<Triangle color="hsl(0, 84%, 60%)" />} label="Unité pompier en service" />
                  <Item icon={<Triangle color="hsl(25, 95%, 53%)" />} label="Unité médicale en service" />
                </>
              )}
              {layers.sos && (
                <Item icon={<Dot color="hsl(0, 84%, 60%)" pulse />} label="Alerte SOS active (citoyen en danger)" />
              )}
              {layers.structures && (
                <Item icon={<Square color="hsl(142, 71%, 45%)" />} label="Structure de santé (hôpital, centre…)" />
              )}
              {layers.rescuers && (
                <Item
                  icon={<Dot color="hsl(142, 71%, 45%)" className="ring-2 ring-green-400/30" />}
                  label="Secouriste actif sur le terrain"
                />
              )}
            </LegendSection>
          )}

          {/* ── Statuts des unités ── */}
          {layers.units && (
            <LegendSection title="Statuts des unités">
              <Item icon={<Dot color="hsl(142, 71%, 45%)" />} label="Disponible" />
              <Item icon={<Dot color="hsl(38, 92%, 50%)" />} label="En intervention" />
              <Item icon={<Dot color="hsl(214, 84%, 56%)" />} label="En patrouille" />
              <Item icon={<Dot color="hsl(0, 0%, 60%)" />} label="En pause" />
              <Item icon={<Dot color="hsl(0, 84%, 60%)" />} label="Hors ligne" />
            </LegendSection>
          )}

          {/* ── Analyse d'avenue ── */}
          {hasAvenueAnalysis && (
            <LegendSection title="Analyse d'avenue">
              <Item icon={<DashedLine color="hsl(214, 84%, 56%)" />} label="Corridor de surveillance (zone d'intervention rapide)" />

              {/* Gradient de risque */}
              <div className="pl-0.5 space-y-1">
                <span className="text-[9px] text-muted-foreground font-medium uppercase tracking-wider">Niveau de risque par segment</span>
                <div className="flex items-center gap-0.5">
                  <div className="flex h-2 flex-1 rounded-full overflow-hidden">
                    <div className="flex-1" style={{ background: "hsl(142, 71%, 45%)" }} />
                    <div className="flex-1" style={{ background: "hsl(38, 92%, 50%)" }} />
                    <div className="flex-1" style={{ background: "hsl(25, 95%, 53%)" }} />
                    <div className="flex-1" style={{ background: "hsl(0, 84%, 60%)" }} />
                  </div>
                </div>
                <div className="flex justify-between text-[8px] text-muted-foreground">
                  <span>Sûr</span>
                  <span>À surveiller</span>
                  <span>À risque</span>
                  <span>Critique</span>
                </div>
              </div>

              <Item
                icon={<Dot color="hsl(45, 93%, 58%)" className="shadow-[0_0_6px_hsl(45,93%,58%)]" />}
                label="Nœud d'intersection (virage ralentissant les véhicules)"
              />
              <Item
                icon={<span className="inline-flex items-center justify-center w-4 h-3 rounded-sm bg-primary text-[7px] font-bold text-primary-foreground shrink-0">A</span>}
                label="Points d'entrée de la rue (début / fin)"
              />
              <Item
                icon={<span className="inline-flex items-center justify-center w-3 h-3 text-[8px] shrink-0">⭐</span>}
                label="Point d'accès recommandé (unité la plus proche)"
              />
            </LegendSection>
          )}

          {/* ── Itinéraire ── */}
          {hasRoute && (
            <LegendSection title="Itinéraire">
              <Item icon={<Line color="hsl(214, 84%, 56%)" />} label="Itinéraire recommandé" />
              <Item icon={<DashedLine color="hsl(0, 0%, 55%)" />} label="Itinéraire alternatif" />
            </LegendSection>
          )}

          {/* ── Signalements ── */}
          {showSignalements && (
            <LegendSection title="Signalements">
              <Item icon={<Dot color="#BE185D" />} label="Agression" />
              <Item icon={<Dot color="#7C3AED" />} label="Vol" />
              <Item icon={<Dot color="#DA1E28" />} label="Accident" />
              <Item icon={<Dot color="#0EA5E9" />} label="Infrastructure" />
              <Item icon={<Dot color="#10B981" />} label="Environnement" />
              <Item icon={<Dot color="#6B7280" />} label="Autre" />
            </LegendSection>
          )}

          {/* ── Zones ── */}
          {showZones && (
            <LegendSection title="Zones" defaultOpen={false}>
              {layers.sectors && (
                <Item icon={<DashedLine color="hsl(214, 84%, 56%)" />} label="Limite de commune" />
              )}
              {layers.healthZones && (
                <Item icon={<DashedLine color="hsl(142, 71%, 45%)" />} label="Zone de santé" />
              )}
            </LegendSection>
          )}

        </div>
      </ScrollArea>
    </div>
  );
}
