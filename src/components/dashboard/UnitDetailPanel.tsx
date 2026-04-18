/**
 * ============================================================================
 * UnitDetailPanel — Fiche détaillée d'une unité mobile avec appel Agora
 * ============================================================================
 */

import { type Unit } from "@/types/models";
import { Battery, Wifi, Smartphone, MapPin, Clock, User, X, Navigation, Radio, Shield, Phone, Video, PhoneCall } from "lucide-react";
import { cn } from "@/lib/utils";
import { CopyableCoordinates } from "./CopyableCoordinates";

interface UnitDetailPanelProps {
  unit: Unit | null;
  onClose: () => void;
  onCallUnit?: (unit: Unit, type: "audio" | "video") => void;
  onLocateUnit?: (unit: Unit) => void;
}

const statusLabels: Record<string, string> = {
  available: "Disponible",
  en_intervention: "En intervention",
  en_patrouille: "En patrouille",
  en_pause: "En pause",
  hors_ligne: "Hors ligne",
};

const statusColors: Record<string, string> = {
  available: "text-success",
  en_intervention: "text-warning",
  en_patrouille: "text-primary",
  en_pause: "text-muted-foreground",
  hors_ligne: "text-critical",
};

const statusDotColors: Record<string, string> = {
  available: "bg-success",
  en_intervention: "bg-warning",
  en_patrouille: "bg-primary",
  en_pause: "bg-muted-foreground",
  hors_ligne: "bg-critical",
};

const typeLabels: Record<string, string> = { police: "Police", pompier: "Pompier", medical: "Médical" };
const typeColors: Record<string, string> = { police: "text-police", pompier: "text-pompier", medical: "text-medical" };
const typeBgColors: Record<string, string> = { police: "bg-police/10", pompier: "bg-pompier/10", medical: "bg-medical/10" };

export function UnitDetailPanel({ unit, onClose, onCallUnit, onLocateUnit }: UnitDetailPanelProps) {
  if (!unit) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-center">
        <div>
          <Navigation className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-xs text-muted-foreground">Sélectionnez une unité</p>
        </div>
      </div>
    );
  }

  const batteryColor = unit.battery > 50 ? "text-success" : unit.battery > 20 ? "text-warning" : "text-critical";
  const batteryBg = unit.battery > 50 ? "bg-success" : unit.battery > 20 ? "bg-warning" : "bg-critical";
  const isOnline = unit.status !== "hors_ligne";

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Header */}
      <div className="p-3 border-b border-border">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Fiche Unité</div>
          <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-3 h-3" />
          </button>
        </div>
        <div className="flex items-center gap-2.5">
          <div className={cn("w-8 h-8 flex items-center justify-center", typeBgColors[unit.type])}>
            <Shield className={cn("w-4 h-4", typeColors[unit.type])} />
          </div>
          <div>
            <div className="text-sm font-semibold text-foreground">{unit.callsign}</div>
            <div className={cn("text-[9px] font-medium uppercase", typeColors[unit.type])}>{typeLabels[unit.type]}</div>
          </div>
        </div>
      </div>

      {/* Call Actions — Appeler l'unité */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <PhoneCall className="w-3 h-3" /> Communication
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => onCallUnit?.(unit, "audio")}
            disabled={!isOnline}
            className={cn(
              "flex items-center justify-center gap-1.5 px-2 py-2 text-[10px] font-semibold transition-colors rounded",
              isOnline
                ? "bg-success text-white hover:bg-success/90"
                : "bg-muted text-muted-foreground cursor-not-allowed"
            )}
          >
            <Phone className="w-3.5 h-3.5" /> Appel Audio
          </button>
          <button
            onClick={() => onCallUnit?.(unit, "video")}
            disabled={!isOnline}
            className={cn(
              "flex items-center justify-center gap-1.5 px-2 py-2 text-[10px] font-semibold transition-colors rounded",
              isOnline
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-muted text-muted-foreground cursor-not-allowed"
            )}
          >
            <Video className="w-3.5 h-3.5" /> Appel Vidéo
          </button>
        </div>
        {!isOnline && (
          <p className="text-[9px] text-critical mt-1">Unité hors ligne — Communication impossible</p>
        )}
      </div>

      {/* Status */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">Statut</div>
        <div className="flex items-center gap-1.5 mb-2">
          <div className={cn("w-2 h-2 rounded-full", statusDotColors[unit.status])} />
          <span className={cn("text-xs font-semibold", statusColors[unit.status])}>{statusLabels[unit.status]}</span>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {(["available", "en_patrouille", "en_intervention", "en_pause"] as const).map(status => (
            <button key={status} className={cn(
              "px-2 py-1 text-[9px] font-medium transition-colors border",
              unit.status === status ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground hover:bg-accent"
            )}>
              {statusLabels[status]}
            </button>
          ))}
        </div>
      </div>

      {/* Agent */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <User className="w-3 h-3" /> Agent Assigné
        </div>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded bg-accent flex items-center justify-center text-[10px] font-semibold text-foreground">
            {unit.agentName.split(" ").map(n => n[0]).join("").slice(0, 2)}
          </div>
          <div>
            <div className="text-xs font-medium text-foreground">{unit.agentName}</div>
            <div className="text-[9px] text-muted-foreground">{unit.id}</div>
          </div>
        </div>
      </div>

      {/* GPS Position */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <MapPin className="w-3 h-3" /> Position
        </div>
        {unit.lat === 0 && unit.lng === 0 ? (
          <div className="flex items-center gap-2 text-xs text-warning">
            <MapPin className="w-3 h-3 animate-pulse" />
            <span>En attente de signal GPS — L'application de terrain n'a pas encore transmis de position.</span>
          </div>
        ) : (
          <div className="space-y-1 text-xs">
            <div className="flex justify-between items-center"><span className="text-muted-foreground">Coordonnées</span><CopyableCoordinates lat={unit.lat} lng={unit.lng} className="text-[10px]" /></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Cap</span><span className="text-foreground font-mono">{unit.heading}°</span></div>
          </div>
        )}
      </div>

      {/* Machine health */}
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2 flex items-center gap-1">
          <Smartphone className="w-3 h-3" /> Santé Machine
        </div>
        <div className="space-y-2">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Battery className={cn("w-3 h-3", batteryColor)} /> Batterie</span>
              <span className={cn("text-[10px] font-semibold font-mono", batteryColor)}>{unit.battery}%</span>
            </div>
            <div className="h-1 bg-muted overflow-hidden rounded-full">
              <div className={cn("h-full transition-all rounded-full", batteryBg)} style={{ width: `${unit.battery}%` }} />
            </div>
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground flex items-center gap-1"><Wifi className="w-3 h-3" /> Réseau</span><span className="text-foreground font-mono">{unit.network}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground flex items-center gap-1"><Radio className="w-3 h-3" /> Version</span><span className="text-foreground font-mono">v{unit.appVersion}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Tablette</span><span className="text-foreground font-mono">{unit.tabletId}</span></div>
            {unit.vehiclePlate && (
              <div className="flex justify-between"><span className="text-muted-foreground">Plaque</span><span className="text-foreground font-mono">{unit.vehiclePlate}</span></div>
            )}
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="p-3 space-y-1.5">
        <button
          onClick={() => onLocateUnit?.(unit)}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors rounded">
          <Navigation className="w-3 h-3" /> Localiser sur Radar
        </button>
        <button className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border text-foreground hover:bg-accent transition-colors rounded">
          <Clock className="w-3 h-3" /> Historique
        </button>
      </div>
    </div>
  );
}
