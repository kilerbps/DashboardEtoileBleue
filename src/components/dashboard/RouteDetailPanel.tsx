/**
 * RouteDetailPanel — Panneau d'intelligence opérationnelle draggable
 * Affiche des détails contextuels sur la destination (unité/structure) depuis la DB
 */

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { X, GripVertical, Shield, Flame, Hospital, Building2, Battery, Wifi, Clock, Users, BedDouble, Phone, Stethoscope, Navigation, AlertTriangle, CheckCircle2, Minus, Maximize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Unit, Structure } from "@/types/models";

interface RouteDetailPanelProps {
  routeLabel: string;
  units: Unit[];
  structures: Structure[];
  targetLat: number;
  targetLng: number;
  destLat: number;
  destLng: number;
  onClose: () => void;
  onNavigateModule?: (module: string, id?: string) => void;
  initialPos?: { x: number; y: number } | null;
  onPosChange?: (pos: { x: number; y: number }) => void;
}

const TYPE_ICONS: Record<string, typeof Shield> = {
  police: Shield, pompier: Flame, medical: Hospital,
};

const STATUS_LABELS: Record<string, string> = {
  available: "Disponible", en_intervention: "En intervention", en_patrouille: "En patrouille",
  en_pause: "En pause", hors_ligne: "Hors ligne",
};

const STATUS_COLORS: Record<string, string> = {
  available: "text-success", en_intervention: "text-warning", en_patrouille: "text-primary",
  en_pause: "text-muted-foreground", hors_ligne: "text-destructive",
};

export function RouteDetailPanel({ routeLabel, units, structures, targetLat, targetLng, destLat, destLng, onClose, onNavigateModule, initialPos, onPosChange }: RouteDetailPanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(initialPos || { x: Math.max(16, window.innerWidth - 660), y: 60 });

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

  // Find destination entity
  const matchedUnit = useMemo(() =>
    units.find(u => Math.abs(u.lat - destLat) < 0.001 && Math.abs(u.lng - destLng) < 0.001),
    [units, destLat, destLng]
  );
  const matchedStructure = useMemo(() =>
    structures.find(s => Math.abs(s.lat - destLat) < 0.001 && Math.abs(s.lng - destLng) < 0.001),
    [structures, destLat, destLng]
  );

  // Operational recommendations
  const recommendations = useMemo(() => {
    const recs: Array<{ icon: typeof CheckCircle2; text: string; type: "success" | "warning" | "info" }> = [];
    if (matchedUnit) {
      if (matchedUnit.status === "available") recs.push({ icon: CheckCircle2, text: "Unité disponible pour dispatch immédiat", type: "success" });
      else if (matchedUnit.status === "en_intervention") recs.push({ icon: AlertTriangle, text: "Unité en intervention — confirmer disponibilité", type: "warning" });
      if (matchedUnit.battery !== undefined && matchedUnit.battery < 20) recs.push({ icon: Battery, text: `Batterie critique (${matchedUnit.battery}%)`, type: "warning" });
    }
    if (matchedStructure) {
      if (matchedStructure.availableBeds !== undefined && matchedStructure.availableBeds > 0) recs.push({ icon: CheckCircle2, text: `${matchedStructure.availableBeds} lit(s) disponible(s)`, type: "success" });
      else if (matchedStructure.availableBeds === 0) recs.push({ icon: AlertTriangle, text: "Aucun lit disponible — envisager alternative", type: "warning" });
      if (matchedStructure.isOpen) recs.push({ icon: CheckCircle2, text: "Structure actuellement ouverte", type: "success" });
    }
    return recs;
  }, [matchedUnit, matchedStructure]);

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
          {matchedUnit ? (() => { const I = TYPE_ICONS[matchedUnit.type] || Shield; return <I className="w-3 h-3 text-primary flex-shrink-0" />; })()
            : <Building2 className="w-3 h-3 text-success flex-shrink-0" />}
          <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-foreground truncate">
            Intel — {routeLabel}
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
      <div className="px-3 py-2 space-y-2 max-h-[320px] overflow-y-auto">
        {/* Unit details */}
        {matchedUnit && (
          <div className="space-y-1.5">
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold">Unité de destination</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
              <div className="text-muted-foreground">Indicatif</div>
              <div className="font-mono font-bold text-foreground">{matchedUnit.callsign}</div>
              <div className="text-muted-foreground">Agent</div>
              <div className="text-foreground">{matchedUnit.agentName}</div>
              <div className="text-muted-foreground">Statut</div>
              <div className={cn("font-medium", STATUS_COLORS[matchedUnit.status])}>{STATUS_LABELS[matchedUnit.status]}</div>
              <div className="text-muted-foreground">Batterie</div>
              <div className="flex items-center gap-1 text-foreground">
                <Battery className="w-3 h-3" /> {matchedUnit.battery}%
              </div>
              <div className="text-muted-foreground">Réseau</div>
              <div className="flex items-center gap-1 text-foreground">
                <Wifi className="w-3 h-3" /> {matchedUnit.network}
              </div>
              {matchedUnit.vehiclePlate && (
                <>
                  <div className="text-muted-foreground">Véhicule</div>
                  <div className="text-foreground font-mono">{matchedUnit.vehicleType} · {matchedUnit.vehiclePlate}</div>
                </>
              )}
            </div>
            <button
              onClick={() => onNavigateModule?.("fleet", matchedUnit.id)}
              className="w-full mt-1 px-2 py-1 text-[9px] font-bold uppercase bg-primary/10 text-primary rounded hover:bg-primary/20 transition-colors flex items-center justify-center gap-1"
            >
              <Navigation className="w-2.5 h-2.5" /> Voir fiche complète
            </button>
          </div>
        )}

        {/* Structure details */}
        {matchedStructure && (
          <div className="space-y-1.5">
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold">Structure de destination</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
              <div className="text-muted-foreground">Nom</div>
              <div className="font-semibold text-foreground">{matchedStructure.name}</div>
              {(matchedStructure as any).shortName && (
                <>
                  <div className="text-muted-foreground">Nom court</div>
                  <div className="font-mono text-foreground">{(matchedStructure as any).shortName}</div>
                </>
              )}
              <div className="text-muted-foreground">Type</div>
              <div className="text-foreground">{matchedStructure.type}</div>
              <div className="text-muted-foreground">Téléphone</div>
              <div className="font-mono text-foreground">{matchedStructure.phone}</div>
              {matchedStructure.availableBeds !== undefined && (
                <>
                  <div className="text-muted-foreground">Lits dispo</div>
                  <div className="flex items-center gap-1">
                    <BedDouble className="w-3 h-3 text-success" />
                    <span className="font-bold text-success">{matchedStructure.availableBeds}</span>
                    <span className="text-muted-foreground">/ {matchedStructure.capacity}</span>
                  </div>
                </>
              )}
              <div className="text-muted-foreground">Contact</div>
              <div className="text-foreground">{matchedStructure.contactPerson || "—"}</div>
              <div className="text-muted-foreground">Horaires</div>
              <div className="text-foreground">{matchedStructure.operatingHours}</div>
            </div>

            {matchedStructure.specialties.length > 0 && (
              <div>
                <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1 flex items-center gap-1">
                  <Stethoscope className="w-2.5 h-2.5" /> Spécialités
                </div>
                <div className="flex flex-wrap gap-1">
                  {matchedStructure.specialties.slice(0, 6).map(s => (
                    <span key={s} className="text-[8px] px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded">{s}</span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-1.5 mt-1">
              <button
                onClick={() => onNavigateModule?.("structures", matchedStructure.id)}
                className="flex-1 px-2 py-1 text-[9px] font-bold uppercase bg-success/10 text-success rounded hover:bg-success/20 transition-colors flex items-center justify-center gap-1"
              >
                <Navigation className="w-2.5 h-2.5" /> Fiche
              </button>
              <button
                className="flex-1 px-2 py-1 text-[9px] font-bold uppercase bg-accent text-foreground rounded hover:bg-accent/80 transition-colors flex items-center justify-center gap-1"
              >
                <Phone className="w-2.5 h-2.5" /> Appeler
              </button>
            </div>
          </div>
        )}

        {/* No match */}
        {!matchedUnit && !matchedStructure && (
          <div className="text-[10px] text-muted-foreground text-center py-4">
            Aucune donnée de destination disponible
          </div>
        )}

        {/* Recommendations */}
        {recommendations.length > 0 && (
          <div className="pt-1.5 border-t border-border space-y-1">
            <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold">Recommandations</div>
            {recommendations.map((rec, i) => (
              <div key={i} className={cn(
                "flex items-start gap-1.5 px-2 py-1 rounded text-[9px]",
                rec.type === "success" ? "bg-success/10 text-success" : rec.type === "warning" ? "bg-warning/10 text-warning" : "bg-primary/10 text-primary"
              )}>
                <rec.icon className="w-3 h-3 flex-shrink-0 mt-0.5" />
                <span>{rec.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* Coordinates */}
        <div className="pt-1.5 border-t border-border">
          <div className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Coordonnées</div>
          <div className="grid grid-cols-2 gap-2 text-[9px] font-mono text-muted-foreground">
            <div>Origine: {targetLat.toFixed(4)}°, {targetLng.toFixed(4)}°</div>
            <div>Dest: {destLat.toFixed(4)}°, {destLng.toFixed(4)}°</div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
