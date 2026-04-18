/**
 * ============================================================================
 * FleetModule — Gestion de la Flotte (Enrichi + Redimensionnable)
 * ============================================================================
 * 
 * Vue complète de toutes les unités mobiles avec :
 * - Tableau détaillé avec tri et filtres
 * - Création d'unités avec rattachement d'agents
 * - Panneau de détail interactif avec télémétrie
 * - Statistiques de la flotte
 * - Panneaux redimensionnables
 * 
 * CONNEXION BACKEND :
 * - Liste : GET /api/units (+ WebSocket "units:telemetry" pour live)
 * - Création : POST /api/units { callsign, type, vehicleType, ... }
 * - Modification : PATCH /api/units/:id
 * - Suppression : DELETE /api/units/:id
 * - Rattachement d'agent : PATCH /api/units/:id { assignedAgentIds: [...] }
 * ============================================================================
 */

import { useState, useEffect } from "react";
import { type Unit, type UnitType } from "@/types/models";
import { useAgents, useCreateUnit, useDeleteUnit, type DBAgent } from "@/hooks/useSupabaseData";
import { supabase } from "@/integrations/supabase/client";
import {
  Battery, Wifi, Search, Plus, X, User, Check, Truck,
  MapPin, Signal, Smartphone, Activity, Edit2, Trash2, Crosshair, Clock,
} from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { UnitDetailPanel } from "./UnitDetailPanel";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";

interface FleetModuleProps {
  units: Unit[];
  onUnitsChange?: (units: Unit[]) => void;
  onLocateUnit?: (unit: Unit) => void;
  onCallUnit?: (unit: Unit, type: "audio" | "video") => void;
}

const statusLabels: Record<string, string> = {
  available: "Disponible", en_intervention: "En intervention",
  en_patrouille: "En patrouille", en_pause: "En pause", hors_ligne: "Hors ligne",
};
const statusColors: Record<string, string> = {
  available: "text-success", en_intervention: "text-warning",
  en_patrouille: "text-primary", en_pause: "text-muted-foreground", hors_ligne: "text-critical",
};
const typeLabels: Record<UnitType, string> = { police: "Police", pompier: "Pompier", medical: "Médical" };

export function FleetModule({ units: initialUnits, onUnitsChange, onLocateUnit, onCallUnit }: FleetModuleProps) {
  const [units, setUnits] = useState<Unit[]>(initialUnits);
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newUnit, setNewUnit] = useState<Partial<Unit>>({ type: "police", status: "available", assignedAgentIds: [] });
  const { data: dbAgents = [] } = useAgents();
  const createUnitMutation = useCreateUnit();
  const deleteUnitMutation = useDeleteUnit();
  
  // Convert DB agents to legacy format
  const agents = dbAgents.map(a => ({
    id: a.id, firstName: a.first_name, lastName: a.last_name, grade: a.grade,
    type: a.type as UnitType, phone: a.phone, matricule: a.matricule,
    specialization: a.specialization || "Général", available: a.available ?? true,
    assignedUnitId: a.assigned_unit_id, photoUrl: a.photo_url || undefined,
    dateJoined: new Date(a.date_joined || Date.now()),
  }));

  useEffect(() => {
    setUnits(initialUnits);
    // Preserve selectedUnit by refreshing its data from the new list
    if (selectedUnit) {
      const updated = initialUnits.find(u => u.id === selectedUnit.id);
      setSelectedUnit(updated || null);
    }
  }, [initialUnits]);

  const filtered = units.filter(u => {
    const matchSearch = u.callsign.toLowerCase().includes(search.toLowerCase()) || u.agentName.toLowerCase().includes(search.toLowerCase());
    const matchType = filterType === "all" || u.type === filterType;
    const matchStatus = filterStatus === "all" || u.status === filterStatus;
    return matchSearch && matchType && matchStatus;
  });

  const stats = {
    total: units.length,
    available: units.filter(u => u.status === "available").length,
    intervention: units.filter(u => u.status === "en_intervention").length,
    lowBattery: units.filter(u => u.battery < 25).length,
    offline: units.filter(u => u.status === "hors_ligne").length,
  };

  const handleCreateUnit = async () => {
    if (!newUnit.callsign || !newUnit.vehicleType) return;
    const agentIds = newUnit.assignedAgentIds || [];
    
    createUnitMutation.mutate({
      callsign: newUnit.callsign!,
      type: newUnit.type as string,
      status: "available",
      location_lat: null,
      location_lng: null,
      heading: null,
      agent_name: newUnit.agentName || "Non assigné",
      battery: null,
      network: null,
      app_version: "3.2.1",
      tablet_id: newUnit.tabletId || `TAB-${newUnit.type?.slice(0, 1).toUpperCase()}${String(units.length + 1).padStart(3, "0")}`,
      vehicle_type: newUnit.vehicleType,
      vehicle_plate: newUnit.vehiclePlate || "",
      personnel: agentIds,
    } as any, {
      onSuccess: async (createdUnit: any) => {
        // Persist agent assignments in users_directory
        if (agentIds.length > 0 && createdUnit?.id) {
          await Promise.all(agentIds.map(agentId =>
            supabase.from("users_directory")
              .update({ assigned_unit_id: createdUnit.id })
              .eq("id", agentId)
          ));
        }
      },
    });
    setShowCreateForm(false);
    setNewUnit({ type: "police", status: "available", assignedAgentIds: [] });
  };

  const handleDeleteUnit = (id: string) => {
    deleteUnitMutation.mutate(id);
    setSelectedUnit(null);
  };

  const toggleAgentAssignment = (agentId: string) => {
    setNewUnit(prev => {
      const ids = prev.assignedAgentIds || [];
      const agent = agents.find(a => a.id === agentId);
      if (ids.includes(agentId)) {
        return { ...prev, assignedAgentIds: ids.filter(id => id !== agentId) };
      }
      return { ...prev, assignedAgentIds: [...ids, agentId], agentName: agent ? `${agent.grade} ${agent.lastName}` : prev.agentName };
    });
  };

  const availableAgents = agents.filter(a => a.type === newUnit.type);

  return (
    <div className="h-full flex flex-col">
      {/* Statistiques rapides */}
      <div className="px-3 py-2 border-b border-border flex items-center gap-4 flex-shrink-0 bg-card">
        <FleetStat label="Total" value={stats.total} icon={Truck} />
        <FleetStat label="Disponibles" value={stats.available} icon={Check} color="text-success" />
        <FleetStat label="En intervention" value={stats.intervention} icon={Activity} color="text-warning" />
        <FleetStat label="Batterie faible" value={stats.lowBattery} icon={Battery} color="text-critical" />
        <FleetStat label="Hors ligne" value={stats.offline} icon={Signal} color="text-critical" />
      </div>

      <div className="flex-1 overflow-hidden">
        <ResizablePanelGroup direction="horizontal">
          <ResizablePanel defaultSize={60} minSize={40}>
            <div className="h-full flex flex-col">
              {/* En-tête */}
              <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs font-semibold text-foreground">Gestion de la Flotte</h2>
                    <InfoTip content="Inventaire complet des véhicules d'intervention. Suivez en temps réel la position, le statut, le niveau de batterie et l'agent affecté à chaque unité mobile." side="bottom" />
                  </div>
                  <p className="text-[9px] text-muted-foreground mt-0.5">{filtered.length} unités affichées</p>
                </div>
                <button onClick={() => { setShowCreateForm(true); setSelectedUnit(null); }}
                  className="flex items-center gap-1 px-2.5 py-1 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                  <Plus className="w-3 h-3" /> Nouvelle Unité
                </button>
              </div>

              {/* Filtres */}
              <div className="px-3 py-1.5 border-b border-border flex items-center gap-3 flex-shrink-0">
                <div className="flex items-center gap-1">
                  {(["all", "police", "pompier", "medical"] as const).map(type => (
                    <button key={type} onClick={() => setFilterType(type)}
                      className={cn("px-2 py-0.5 text-[9px] transition-colors uppercase tracking-wider font-medium",
                        filterType === type ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                      )}>{type === "all" ? "Tous" : typeLabels[type]}</button>
                  ))}
                </div>
                <div className="w-px h-4 bg-border" />
                <div className="flex items-center gap-1">
                  {(["all", "available", "en_intervention", "hors_ligne"] as const).map(status => (
                    <button key={status} onClick={() => setFilterStatus(status)}
                      className={cn("px-1.5 py-0.5 text-[9px] transition-colors font-medium",
                        filterStatus === status ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                      )}>{status === "all" ? "Tous statuts" : statusLabels[status]}</button>
                  ))}
                </div>
              </div>

              {/* Recherche */}
              <div className="px-3 py-1.5 border-b border-border flex-shrink-0">
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                  <input type="text" placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
                    className="w-full pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
                </div>
              </div>

              {/* Tableau */}
              <div className="flex-1 overflow-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Indicatif</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Agent</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Type</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Véhicule</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Statut</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">GPS</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Batterie</th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold"></th>
                      <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(unit => (
                      <tr key={unit.id}
                        onClick={() => { setSelectedUnit(selectedUnit?.id === unit.id ? null : unit); setShowCreateForm(false); }}
                        className={cn("border-b border-border/50 transition-colors cursor-pointer",
                          selectedUnit?.id === unit.id ? "bg-accent/50" : "hover:bg-accent/30"
                        )}>
                        <td className="px-3 py-2 font-medium text-foreground">{unit.callsign}</td>
                        <td className="px-3 py-2 text-foreground">{unit.agentName}</td>
                        <td className="px-3 py-2">
                          <span className={cn("text-[9px] px-1.5 py-0.5 font-medium uppercase",
                            unit.type === "police" ? "bg-police/10 text-police" : unit.type === "pompier" ? "bg-pompier/10 text-pompier" : "bg-medical/10 text-medical"
                          )}>{typeLabels[unit.type]}</span>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{unit.vehicleType || "—"}</td>
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-1">
                            {unit.status !== "hors_ligne" && <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse inline-block" />}
                            <span className={cn("font-medium", statusColors[unit.status])}>{statusLabels[unit.status]}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          {(unit.lat != null && unit.lat !== 0 && unit.lng != null && unit.lng !== 0) ? (
                            <div className="flex flex-col">
                              <span className="flex items-center gap-1 text-success text-[9px]">
                                <MapPin className="w-3 h-3" />
                                <span className="font-mono">{unit.lat?.toFixed(3)}</span>
                              </span>
                              {unit.lastLocationUpdate && (
                                <span className="text-[8px] text-muted-foreground ml-4">
                                  {formatDistanceToNow(new Date(unit.lastLocationUpdate), { addSuffix: true, locale: fr })}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[9px] text-muted-foreground/50 italic">En attente GPS</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1">
                            <Battery className={cn("w-3 h-3", unit.battery > 50 ? "text-success" : unit.battery > 20 ? "text-warning" : "text-critical")} />
                            <span className="font-mono">{unit.battery}%</span>
                          </div>
                        </td>
                        <td className="px-3 py-1">
                          {onLocateUnit && unit.status !== "hors_ligne" && (
                            <button
                              onClick={(e) => { e.stopPropagation(); onLocateUnit(unit); }}
                              className="flex items-center gap-1 px-1.5 py-0.5 text-[9px] text-primary hover:bg-primary/10 transition-colors"
                              title="Localiser sur le radar d'urgence"
                            >
                              <Crosshair className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel defaultSize={40} minSize={25}>
            <div className="h-full bg-card flex flex-col overflow-hidden">
              {showCreateForm ? (
                <div className="flex flex-col h-full overflow-y-auto">
                  <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Créer une Unité</div>
                    <button onClick={() => setShowCreateForm(false)} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    <div>
                      <label className="text-[9px] text-muted-foreground mb-1 block">Type *</label>
                      <div className="grid grid-cols-3 gap-1">
                        {(["police", "pompier", "medical"] as UnitType[]).map(type => (
                          <button key={type} onClick={() => setNewUnit(p => ({ ...p, type, assignedAgentIds: [] }))}
                            className={cn("px-2 py-1 text-[9px] font-medium border transition-colors",
                              newUnit.type === type
                                ? `${type === "police" ? "bg-police/10 text-police" : type === "pompier" ? "bg-pompier/10 text-pompier" : "bg-medical/10 text-medical"} border-current`
                                : "border-border text-muted-foreground"
                            )}>{typeLabels[type]}</button>
                        ))}
                      </div>
                    </div>
                    <InputField label="Indicatif *" value={newUnit.callsign || ""} onChange={v => setNewUnit(p => ({ ...p, callsign: v }))} placeholder="DELTA-01" />
                    <InputField label="Véhicule *" value={newUnit.vehicleType || ""} onChange={v => setNewUnit(p => ({ ...p, vehicleType: v }))} placeholder="Ambulance" />
                    <InputField label="Plaque" value={newUnit.vehiclePlate || ""} onChange={v => setNewUnit(p => ({ ...p, vehiclePlate: v }))} placeholder="KIN-1234-CD" />
                    <InputField label="ID Tablette" value={newUnit.tabletId || ""} onChange={v => setNewUnit(p => ({ ...p, tabletId: v }))} placeholder="TAB-M004" />

                    <div>
                      <label className="text-[9px] text-muted-foreground mb-1 block">Agents ({(newUnit.assignedAgentIds || []).length})</label>
                      <div className="space-y-0.5 max-h-32 overflow-y-auto">
                        {availableAgents.map(agent => {
                          const isAssigned = (newUnit.assignedAgentIds || []).includes(agent.id);
                          return (
                            <button key={agent.id} onClick={() => toggleAgentAssignment(agent.id)}
                              className={cn("w-full flex items-center gap-1.5 px-2 py-1 text-[10px] transition-colors text-left",
                                isAssigned ? "bg-primary/10 text-primary" : "hover:bg-accent text-foreground"
                              )}>
                              {isAssigned && <Check className="w-2.5 h-2.5 flex-shrink-0" />}
                              <User className={cn("w-2.5 h-2.5 flex-shrink-0", !isAssigned && "text-muted-foreground")} />
                              <span>{agent.grade} {agent.lastName}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="p-3 border-t border-border flex-shrink-0">
                    <button onClick={handleCreateUnit}
                      disabled={!newUnit.callsign || !newUnit.vehicleType}
                      className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold transition-colors",
                        newUnit.callsign && newUnit.vehicleType ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-muted text-muted-foreground cursor-not-allowed"
                      )}><Plus className="w-3 h-3" /> Créer</button>
                  </div>
                </div>
              ) : selectedUnit ? (
                <div className="flex flex-col h-full">
                  <UnitDetailPanel unit={selectedUnit} onClose={() => setSelectedUnit(null)} onCallUnit={onCallUnit} />
                  <div className="p-2 border-t border-border flex-shrink-0">
                    <button onClick={() => handleDeleteUnit(selectedUnit.id)}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-1 bg-critical/10 text-critical text-[10px] font-medium hover:bg-critical/20 transition-colors">
                      <Trash2 className="w-3 h-3" /> Retirer l'unité
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center p-6 text-center">
                  <div>
                    <Truck className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
                    <p className="text-[10px] text-muted-foreground">Sélectionnez une unité</p>
                    <p className="text-[9px] text-muted-foreground/60 mt-1">Redimensionnez les panneaux avec la poignée</p>
                  </div>
                </div>
              )}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}

function FleetStat({ label, value, icon: Icon, color }: { label: string; value: number; icon: React.ElementType; color?: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <Icon className={cn("w-3 h-3", color || "text-muted-foreground")} />
      <span className={cn("text-xs font-semibold tabular-nums", color || "text-foreground")}>{value}</span>
      <span className="text-[9px] text-muted-foreground uppercase tracking-wider">{label}</span>
    </div>
  );
}

function InputField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div>
      <label className="text-[9px] text-muted-foreground mb-0.5 block">{label}</label>
      <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
    </div>
  );
}
