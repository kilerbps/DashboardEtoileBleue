/**
 * GodsEyeIntelCard v2 — Cinematic CIA-style intel card with enhanced animations
 * Header band, text scramble, avatar reveal, timer drain, 2-column grid
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import { X, Phone, MapPin, Radio, Building2, Siren, User, Battery, Wifi, Heart, Globe, ShieldAlert, Navigation, ExternalLink, Copy, Route, Landmark, Minus, Maximize2, Stethoscope, Signal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useHealthZoneLookup } from "@/hooks/useZones";
import { getNetworkDensityStats } from "@/lib/cellTowerAnalysis";

import type { Unit, Structure } from "@/types/models";
import type { PlaceGeometry } from "./RadarSearchBar";

export interface IntelTarget {
  targetType: "unit" | "citizen" | "structure" | "sos" | "coordinates" | "place";
  targetId?: string;
  targetLabel?: string;
  targetSublabel?: string;
  lat: number;
  lng: number;
  placeGeometry?: PlaceGeometry;
  searchKey?: number;
}

interface CitizenData {
  first_name: string;
  last_name: string;
  phone: string | null;
  blood_type: string | null;
  language: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  photo_url: string | null;
  role: string;
  call_count: number | null;
  last_call_at: string | null;
}

interface IncidentData {
  id: string;
  reference: string;
  title: string;
  type: string;
  priority: string;
  status: string;
  caller_name: string | null;
  caller_phone: string | null;
  description: string | null;
}

interface GodsEyeIntelCardProps {
  target: IntelTarget | null;
  units: Unit[];
  structures: Structure[];
  cellTowers?: import("@/types/models").CellTower[];
  onClose: () => void;
  onNavigateModule?: (module: string, id?: string) => void;
  onCallUnit?: (unit: Unit, type: "audio" | "video") => void;
  instant?: boolean;
}

const PRIORITY_COLORS: Record<string, string> = {
  critical: "text-critical", high: "text-warning", medium: "text-primary", low: "text-muted-foreground",
};

const STATUS_LABELS: Record<string, string> = {
  available: "Disponible", dispatched: "Dispatché", en_route: "En route",
  on_scene: "Sur place", returning: "Retour", offline: "Hors ligne",
};

const TYPE_ICONS: Record<string, typeof Radio> = {
  unit: Radio, citizen: User, structure: Building2, sos: Siren, coordinates: MapPin, place: Landmark,
};

const HEADER_COLORS: Record<string, string> = {
  unit: "from-primary/80 to-primary/40",
  citizen: "from-success/80 to-success/40",
  structure: "from-medical/80 to-medical/40",
  sos: "from-critical/80 to-critical/40",
  coordinates: "from-primary/60 to-primary/30",
  place: "from-primary/70 to-primary/35",
};

const TYPE_BORDER: Record<string, string> = {
  unit: "border-primary/40",
  citizen: "border-success/40",
  structure: "border-medical/40",
  sos: "border-critical/40",
  coordinates: "border-primary/30",
  place: "border-primary/40",
};

const TYPE_GLOW: Record<string, string> = {
  unit: "shadow-[0_0_12px_2px_hsla(214,84%,56%,0.2)]",
  citizen: "shadow-[0_0_12px_2px_hsla(142,71%,45%,0.2)]",
  structure: "shadow-[0_0_12px_2px_hsla(30,95%,55%,0.2)]",
  sos: "shadow-[0_0_16px_4px_hsla(0,72%,51%,0.3)]",
  coordinates: "",
  place: "shadow-[0_0_12px_2px_hsla(214,84%,56%,0.15)]",
};

const BADGE_COLORS: Record<string, string> = {
  unit: "bg-primary/15 text-primary",
  citizen: "bg-success/15 text-success",
  structure: "bg-medical/15 text-medical",
  sos: "bg-critical/15 text-critical",
  coordinates: "bg-primary/15 text-primary",
  place: "bg-primary/15 text-primary",
};

const TYPE_LABELS: Record<string, string> = {
  unit: "UNITÉ", citizen: "CITOYEN", structure: "STRUCTURE", sos: "URGENCE SOS", coordinates: "POSITION", place: "LIEU",
};

// Scramble text effect hook
function useScrambleText(finalText: string, active: boolean, duration = 600) {
  const [display, setDisplay] = useState("CLASSIFIED");
  useEffect(() => {
    if (!active) { setDisplay("CLASSIFIED"); return; }
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@!";
    const steps = 8;
    let step = 0;
    const interval = setInterval(() => {
      step++;
      if (step >= steps) {
        setDisplay(finalText);
        clearInterval(interval);
        return;
      }
      const progress = step / steps;
      const result = finalText.split("").map((ch, i) => {
        if (i < Math.floor(progress * finalText.length)) return ch;
        return chars[Math.floor(Math.random() * chars.length)];
      }).join("");
      setDisplay(result);
    }, duration / steps);
    return () => clearInterval(interval);
  }, [finalText, active, duration]);
  return display;
}

export function GodsEyeIntelCard({ target, units, structures, cellTowers = [], onClose, onNavigateModule, onCallUnit, instant }: GodsEyeIntelCardProps) {
  const [citizenData, setCitizenData] = useState<CitizenData | null>(null);
  const [incidentData, setIncidentData] = useState<IncidentData | null>(null);
  const [exiting, setExiting] = useState(false);
  const [visible, setVisible] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const { getHealthZone } = useHealthZoneLookup();
  const healthZone = target ? getHealthZone(target.lat, target.lng) : null;

  // Reset minimized when target changes
  useEffect(() => { setMinimized(false); }, [target?.targetId, target?.searchKey]);

  const handleClose = useCallback(() => {
    setExiting(true);
    setTimeout(() => { setVisible(false); setExiting(false); onClose(); }, 400);
  }, [onClose]);

  // Load additional data based on target type
  useEffect(() => {
    if (!target || target.targetType === "coordinates") return;
    setCitizenData(null);
    setIncidentData(null);

    const loadData = async () => {
      if (target.targetType === "citizen" && target.targetId) {
        const { data } = await supabase
          .from("users_directory")
          .select("first_name, last_name, phone, blood_type, language, emergency_contact_name, emergency_contact_phone, photo_url, role, call_count, last_call_at")
          .eq("id", target.targetId)
          .maybeSingle();
        if (data) setCitizenData(data);
      } else if (target.targetType === "sos" && target.targetId) {
        const { data } = await supabase
          .from("incidents")
          .select("id, reference, title, type, priority, status, caller_name, caller_phone, description")
          .eq("id", target.targetId)
          .maybeSingle();
        if (data) setIncidentData(data);
      }
    };
    loadData();
  }, [target?.targetId, target?.targetType, target?.lat, target?.lng, target?.searchKey]);

  // Delayed entrance — NO auto-dismiss, card stays until manually closed
  useEffect(() => {
    if (!target || target.targetType === "coordinates") {
      setVisible(false);
      return;
    }
    const entryDelay = instant ? 300 : 1500;
    const showTimer = setTimeout(() => {
      setVisible(true);
    }, entryDelay);

    return () => {
      clearTimeout(showTimer);
    };
  }, [target?.targetType, target?.targetId, target?.lat, target?.lng, target?.searchKey, instant]);

  const scrambledLabel = useScrambleText(
    TYPE_LABELS[target?.targetType || "coordinates"] || "POSITION",
    visible
  );

  if (!visible || !target || target.targetType === "coordinates") return null;

  const unit = target.targetType === "unit" ? units.find(u => u.id === target.targetId) : null;
  const structure = target.targetType === "structure" ? structures.find(s => s.id === target.targetId) : null;
  const Icon = TYPE_ICONS[target.targetType] || MapPin;
  const headerGrad = HEADER_COLORS[target.targetType] || HEADER_COLORS.coordinates;
  const borderColor = TYPE_BORDER[target.targetType] || TYPE_BORDER.coordinates;
  const glowColor = TYPE_GLOW[target.targetType] || "";
  const badgeColor = BADGE_COLORS[target.targetType] || BADGE_COLORS.coordinates;

  const handleCopyAddress = async () => {
    const text = target.placeGeometry?.fullAddress || `${(target.lat ?? 0).toFixed(5)}, ${(target.lng ?? 0).toFixed(5)}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch { /* ignore */ }
  };

  const handleNavigateGMaps = () => {
    window.open(`https://www.google.com/maps?q=${target.lat},${target.lng}`, "_blank");
  };

  return (
    <div className={cn(
      "absolute right-4 top-1/4 z-20 w-[300px]",
      exiting ? "intel-card-exit" : "intel-card-enter"
    )}>
      <div className={cn(
        "intel-corner-brackets intel-scan-line-v2 relative overflow-hidden",
        "bg-card/95 backdrop-blur-md border rounded",
        borderColor, glowColor,
        "animate-[intel-card-glow_2s_ease-in-out_infinite_alternate]"
      )}>
        {/* Classification header band */}
        <div className={cn("intel-header-band bg-gradient-to-r px-3 py-1.5 flex items-center justify-between", headerGrad)}>
          <div className="flex items-center gap-2">
            <Icon className="w-3.5 h-3.5 text-primary-foreground/90" />
            <span className="text-[8px] uppercase tracking-[3px] text-primary-foreground/90 font-bold font-mono intel-scramble-text">
              {scrambledLabel}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setMinimized(m => !m)} className="p-0.5 hover:bg-primary-foreground/10 rounded transition-colors">
              {minimized ? <Maximize2 className="w-3 h-3 text-primary-foreground/70" /> : <Minus className="w-3 h-3 text-primary-foreground/70" />}
            </button>
            <button onClick={handleClose} className="p-0.5 hover:bg-primary-foreground/10 rounded transition-colors">
              <X className="w-3 h-3 text-primary-foreground/70" />
            </button>
          </div>
        </div>

        {!minimized && (
        <>
        {/* Identity section */}
        <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-2.5 border-b border-border/30">
          {/* Avatar with reveal + glitch */}
          {target.targetType === "citizen" && citizenData ? (
            <div className="intel-avatar-reveal">
              {citizenData.photo_url ? (
                <img src={citizenData.photo_url} className="w-12 h-12 rounded-full object-cover border-2 border-border intel-avatar-rgb-glitch" alt="" />
              ) : (
                <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-sm font-bold text-foreground border-2 border-border intel-avatar-rgb-glitch">
                  {citizenData.first_name[0]}{citizenData.last_name[0]}
                </div>
              )}
            </div>
          ) : target.targetType === "unit" && unit ? (
            <div className="intel-avatar-reveal">
              <div className={cn("w-12 h-12 rounded-full flex items-center justify-center text-xs font-bold border-2 border-border intel-avatar-rgb-glitch", badgeColor)}>
                <Radio className="w-5 h-5" />
              </div>
            </div>
          ) : target.targetType === "place" ? (
            <div className="intel-avatar-reveal">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold border-2 border-primary/30 intel-avatar-rgb-glitch">
                {target.placeGeometry?.type === "avenue" ? <Route className="w-5 h-5 text-primary" /> : <Landmark className="w-5 h-5 text-primary" />}
              </div>
            </div>
          ) : (
            <div className="intel-avatar-reveal">
              <div className={cn("w-12 h-12 rounded-full flex items-center justify-center border-2 border-border intel-avatar-rgb-glitch", badgeColor)}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold text-foreground font-mono tracking-wide truncate intel-stagger-row" style={{ animationDelay: "80ms" }}>
              {target.targetLabel || "INCONNU"}
            </div>
            {target.targetSublabel && (
              <div className="text-[8px] text-muted-foreground truncate intel-stagger-row" style={{ animationDelay: "160ms" }}>
                {target.targetSublabel}
              </div>
            )}
            <span className={cn("inline-block text-[7px] px-1.5 py-0.5 rounded font-semibold uppercase mt-0.5", badgeColor)}>
              {TYPE_LABELS[target.targetType]}
            </span>
          </div>
        </div>

        {/* Body — conditional on target type */}
        <div className="px-3 py-2 space-y-1">
          {/* UNIT */}
          {target.targetType === "unit" && unit && (
            <>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                <IntelRow delay={200} label="INDICATIF" value={unit.callsign} mono />
                <IntelRow delay={240} label="STATUT" value={STATUS_LABELS[unit.status] || unit.status} valueClass={unit.status === "available" ? "text-success" : unit.status === "hors_ligne" ? "text-critical" : "text-warning"} />
                <IntelRow delay={280} label="AGENT" value={unit.agentName} />
                <IntelRow delay={320} label="TYPE" value={unit.type} />
              </div>
              {/* Battery + Network bar */}
              <div className="intel-stagger-row flex items-center gap-4 pt-1" style={{ animationDelay: "360ms" }}>
                <div className="flex items-center gap-1.5 text-[8px] text-muted-foreground flex-1">
                  <Battery className="w-3 h-3" />
                  <div className="flex-1 h-1.5 bg-secondary rounded-full overflow-hidden">
                    <div
                      className={cn("h-full rounded-full transition-all", unit.battery > 50 ? "bg-success" : unit.battery > 20 ? "bg-warning" : "bg-critical")}
                      style={{ width: `${unit.battery}%` }}
                    />
                  </div>
                  <span className="font-mono text-[8px]">{unit.battery}%</span>
                </div>
                <span className="flex items-center gap-1 text-[8px] text-muted-foreground"><Wifi className="w-2.5 h-2.5" />{unit.network}</span>
              </div>
              {unit.vehiclePlate && <IntelRow delay={400} label="VÉHICULE" value={`${unit.vehicleType || ""} · ${unit.vehiclePlate}`} />}
              <IntelRow delay={440} label="GPS" value={`${(unit.lat ?? 0).toFixed(4)}°, ${(unit.lng ?? 0).toFixed(4)}°`} mono />
            </>
          )}

          {/* CITIZEN */}
          {target.targetType === "citizen" && (
            <>
              {citizenData ? (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {citizenData.phone && <IntelRow delay={200} label="TÉLÉPHONE" value={citizenData.phone} mono />}
                  <IntelRow delay={240} label="RÔLE" value={citizenData.role.toUpperCase()} />
                  {citizenData.blood_type && <IntelRow delay={280} label="SANG" value={citizenData.blood_type} valueClass="text-critical font-bold" icon={<Heart className="w-2.5 h-2.5" />} />}
                  {citizenData.language && <IntelRow delay={320} label="LANGUE" value={citizenData.language.toUpperCase()} icon={<Globe className="w-2.5 h-2.5" />} />}
                  {citizenData.emergency_contact_name && (
                    <div className="col-span-2">
                      <IntelRow delay={360} label="CONTACT URG." value={`${citizenData.emergency_contact_name} ${citizenData.emergency_contact_phone || ""}`} />
                    </div>
                  )}
                  {citizenData.call_count != null && <IntelRow delay={400} label="APPELS" value={`${citizenData.call_count}`} />}
                </div>
              ) : (
                <>
                  <IntelRow delay={200} label="NOM" value={target.targetLabel || "Inconnu"} />
                  {target.targetSublabel && <IntelRow delay={280} label="INFO" value={target.targetSublabel} />}
                </>
              )}
            </>
          )}

          {/* STRUCTURE */}
          {target.targetType === "structure" && structure && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              <IntelRow delay={200} label="TYPE" value={structure.type} />
              <IntelRow delay={240} label="TÉLÉPHONE" value={structure.phone} mono />
              <div className="col-span-2"><IntelRow delay={280} label="ADRESSE" value={structure.address} /></div>
              <IntelRow delay={320} label="HORAIRES" value={structure.operatingHours} />
              {structure.availableBeds !== undefined && (
                <IntelRow delay={360} label="LITS" value={`${structure.availableBeds} / ${structure.capacity}`} valueClass="text-success font-bold" />
              )}
              {structure.specialties.length > 0 && (
                <div className="col-span-2 intel-stagger-row flex flex-wrap gap-1 pt-0.5" style={{ animationDelay: "400ms" }}>
                  {structure.specialties.slice(0, 4).map(s => (
                    <span key={s} className="text-[7px] px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded">{s}</span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SOS */}
          {target.targetType === "sos" && (
            <>
              {incidentData ? (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  <IntelRow delay={200} label="RÉFÉRENCE" value={incidentData.reference} mono valueClass="text-critical" />
                  <IntelRow delay={240} label="PRIORITÉ" value={incidentData.priority.toUpperCase()} valueClass={PRIORITY_COLORS[incidentData.priority]} />
                  <IntelRow delay={280} label="TYPE" value={incidentData.type} />
                  <IntelRow delay={320} label="CITOYEN" value={incidentData.caller_name || "Inconnu"} />
                  {incidentData.caller_phone && (
                    <div className="col-span-2"><IntelRow delay={360} label="TÉLÉPHONE" value={incidentData.caller_phone} mono /></div>
                  )}
                  {incidentData.description && (
                    <div className="col-span-2 intel-stagger-row text-[8px] text-muted-foreground line-clamp-2 pt-0.5" style={{ animationDelay: "400ms" }}>
                      {incidentData.description}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <IntelRow delay={200} label="ALERTE" value={target.targetLabel || "SOS"} valueClass="text-critical" />
                  {target.targetSublabel && <IntelRow delay={280} label="INFO" value={target.targetSublabel} />}
                </>
              )}
            </>
          )}

          {/* PLACE (avenue / building) */}
          {target.targetType === "place" && target.placeGeometry && (
            <div className="space-y-1">
              <IntelRow delay={200} label="NOM" value={target.placeGeometry.placeName || target.targetLabel || ""} />
              {target.placeGeometry.fullAddress && (
                <IntelRow delay={280} label="ADRESSE" value={target.placeGeometry.fullAddress} />
              )}
              {target.placeGeometry.placeCategory && (
                <IntelRow delay={360} label="CATÉGORIE" value={target.placeGeometry.placeCategory} />
              )}
              <IntelRow delay={440} label="TYPE" value={target.placeGeometry.type === "avenue" ? "Avenue / Route" : "Bâtiment / Lieu"} />
            </div>
          )}

          {/* Network Intel section */}
          {cellTowers.length > 0 && target.lat && target.lng && (() => {
            const ns = getNetworkDensityStats(cellTowers, target.lat, target.lng);
            if (!ns) return null;
            const reliabilityColor = ns.locationReliability === "haute" ? "text-success" : ns.locationReliability === "moyenne" ? "text-warning" : "text-destructive";
            return (
              <div className="intel-stagger-row pt-1 border-t border-border/30 space-y-0.5" style={{ animationDelay: "480ms" }}>
                <div className="flex items-center gap-1 text-[8px] font-semibold" style={{ color: ns.dominantColor }}>
                  <Signal className="w-2.5 h-2.5" />
                  {ns.dominantOperator} · {ns.dominantRadio}
                </div>
                <div className="grid grid-cols-3 gap-1 text-[7px]">
                  <div className="bg-accent/50 rounded px-1 py-0.5 text-center">
                    <div className="font-bold text-foreground">{ns.towersIn2km}</div>
                    <div className="text-muted-foreground">≤2km</div>
                  </div>
                  <div className="bg-accent/50 rounded px-1 py-0.5 text-center">
                    <div className="font-bold" style={{ color: ns.bestSignalColor }}>{ns.bestSignalLabel}</div>
                    <div className="text-muted-foreground">Signal</div>
                  </div>
                  <div className="bg-accent/50 rounded px-1 py-0.5 text-center">
                    <div className={cn("font-bold", reliabilityColor)}>{ns.reliabilityLabel}</div>
                    <div className="text-muted-foreground">Précision</div>
                  </div>
                </div>
                {ns.operatorShares.length > 1 && (
                  <div className="flex gap-1 mt-0.5">
                    {ns.operatorShares.slice(0, 4).map(o => (
                      <span key={o.name} className="text-[7px] px-1 py-px rounded" style={{ color: o.color, background: `${o.color}15` }}>
                        {o.name} {o.pct}%
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Coordinates footer — always visible */}
          <div className="intel-stagger-row flex items-center gap-1 pt-1 border-t border-border/30 text-[8px] text-muted-foreground font-mono" style={{ animationDelay: "500ms" }}>
            <Navigation className="w-2.5 h-2.5" />
            {(target.lat ?? 0).toFixed(5)}°, {(target.lng ?? 0).toFixed(5)}°
          </div>

          {/* Health zone intel — after coordinates */}
          {healthZone && (
            <div className="intel-stagger-row pt-1 border-t border-border/30 space-y-0.5" style={{ animationDelay: "560ms" }}>
              <div className="flex items-center gap-1 text-[8px] text-success font-semibold">
                <Stethoscope className="w-2.5 h-2.5" />
                ZS : {healthZone.zone_sante}
              </div>
              <div className="flex items-center gap-2 text-[7px] text-muted-foreground">
                <span>👥 {healthZone.population.toLocaleString("fr-FR")}</span>
                <span>🏥 {healthZone.nb_aires_sante} AS</span>
                <span>⚕️ {healthZone.nb_ess} ESS</span>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-3 py-2 border-t border-border/50 flex gap-1.5 intel-stagger-row" style={{ animationDelay: "600ms" }}>
          {target.targetType === "unit" && unit && (
            <>
              <IntelButton icon={<Phone className="w-3 h-3" />} label="Appeler" variant="primary" onClick={() => onCallUnit?.(unit, "audio")} />
              <IntelButton icon={<Radio className="w-3 h-3" />} label="Fiche" onClick={() => onNavigateModule?.("fleet", unit.id)} />
            </>
          )}
          {target.targetType === "citizen" && (
            <>
              <IntelButton icon={<Phone className="w-3 h-3" />} label="Appeler" variant="primary" onClick={() => onNavigateModule?.("citizens", target.targetId)} />
              <IntelButton icon={<User className="w-3 h-3" />} label="Profil" onClick={() => onNavigateModule?.("citizens", target.targetId)} />
            </>
          )}
          {target.targetType === "structure" && structure && (
            <IntelButton icon={<Building2 className="w-3 h-3" />} label="Accéder" variant="primary" onClick={() => onNavigateModule?.("structures", structure.id)} />
          )}
          {target.targetType === "sos" && (
            <>
              <IntelButton icon={<ShieldAlert className="w-3 h-3" />} label="Prendre en charge" variant="danger" onClick={() => onNavigateModule?.("callcenter", target.targetId)} />
              <IntelButton icon={<MapPin className="w-3 h-3" />} label="Incident" onClick={() => onNavigateModule?.("callcenter", target.targetId)} />
            </>
          )}
          {target.targetType === "place" && (
            <>
              <IntelButton icon={<Copy className="w-3 h-3" />} label="Copier" onClick={handleCopyAddress} />
              <IntelButton icon={<ExternalLink className="w-3 h-3" />} label="Naviguer" variant="primary" onClick={handleNavigateGMaps} />
            </>
          )}
        </div>
        </>
        )}

      </div>
    </div>
  );
}

// ── Sub-components ──

function IntelRow({ delay, label, value, mono, valueClass, icon }: {
  delay: number; label: string; value: string; mono?: boolean; valueClass?: string; icon?: React.ReactNode;
}) {
  return (
    <div className="intel-stagger-row flex items-center justify-between gap-2" style={{ animationDelay: `${delay}ms` }}>
      <span className="text-[7px] uppercase tracking-wider text-muted-foreground/70 font-semibold flex items-center gap-1 flex-shrink-0">
        {icon}{label}
      </span>
      <span className={cn("text-[9px] text-foreground truncate max-w-[150px] text-right", mono && "font-mono", valueClass)}>
        {value}
      </span>
    </div>
  );
}

function IntelButton({ icon, label, variant, onClick }: {
  icon: React.ReactNode; label: string; variant?: "primary" | "danger"; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[9px] font-semibold rounded transition-colors",
        variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90",
        variant === "danger" && "bg-critical text-primary-foreground hover:bg-critical/90",
        !variant && "bg-accent text-foreground hover:bg-accent/80 border border-border"
      )}
    >
      {icon}
      {label}
    </button>
  );
}
