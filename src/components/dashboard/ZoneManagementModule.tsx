/**
 * ZoneManagementModule — Configuration des zones opérationnelles
 * Triple panneau : liste des zones | détail + communes/unités | carte Mapbox
 */

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { cn } from "@/lib/utils";
import {
  useZones, useZoneUnits, useCreateZone, useUpdateZone, useDeleteZone,
  useAssignUnit, useUnassignUnit, useHealthData, type OperationalZone,
} from "@/hooks/useZones";
import { useUnits } from "@/hooks/useSupabaseData";
import { ZoneMapPreview } from "./ZoneMapPreview";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  MapPinned, Plus, Trash2, Save, X, Search,
  Layers, Truck, AlertTriangle, PenLine, Heart, Users, Undo2,
} from "lucide-react";
import { toast } from "sonner";
import sectorsData from "@/data/kinshasa-sectors.json";

const ALL_COMMUNES = (sectorsData as any).features.map((f: any) => f.properties.name as string).sort();

const ZONE_COLORS = [
  "#3B82F6", "#EF4444", "#10B981", "#F59E0B", "#8B5CF6",
  "#EC4899", "#06B6D4", "#F97316", "#6366F1", "#14B8A6",
];

export function ZoneManagementModule() {
  const { data: zones = [], isLoading } = useZones();
  const { data: zoneUnits = [] } = useZoneUnits();
  const { data: dbUnits = [] } = useUnits();
  const { data: healthData = [] } = useHealthData();
  const createZone = useCreateZone();
  const updateZone = useUpdateZone();
  const deleteZone = useDeleteZone();
  const assignUnit = useAssignUnit();
  const unassignUnit = useUnassignUnit();

  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newZoneName, setNewZoneName] = useState("");
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editColor, setEditColor] = useState("#3B82F6");
  const [editCommunes, setEditCommunes] = useState<string[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [unitSearch, setUnitSearch] = useState("");
  const [communeSearch, setCommuneSearch] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const deleteTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedZone = zones.find(z => z.id === selectedZoneId) || null;

  // Units assigned to selected zone
  const zoneUnitIds = useMemo(() => {
    if (!selectedZoneId) return new Set<string>();
    return new Set(zoneUnits.filter(zu => zu.zone_id === selectedZoneId).map(zu => zu.unit_id));
  }, [zoneUnits, selectedZoneId]);

  // All assigned unit IDs (to warn about reassignment)
  const allAssignedUnits = useMemo(() => {
    const map = new Map<string, string>();
    zoneUnits.forEach(zu => {
      const zone = zones.find(z => z.id === zu.zone_id);
      if (zone) map.set(zu.unit_id, zone.name);
    });
    return map;
  }, [zoneUnits, zones]);

  // Communes already assigned to other zones
  const communeAssignments = useMemo(() => {
    const map = new Map<string, string>();
    zones.forEach(z => {
      if (z.id !== selectedZoneId) {
        z.communes.forEach(c => map.set(c, z.name));
      }
    });
    return map;
  }, [zones, selectedZoneId]);

  const filteredUnits = useMemo(() => {
    const q = unitSearch.toLowerCase();
    return dbUnits.filter(u => {
      if (!q) return true;
      return u.callsign.toLowerCase().includes(q) || (u.agent_name || "").toLowerCase().includes(q);
    });
  }, [dbUnits, unitSearch]);

  const filteredCommunes = useMemo(() => {
    const q = communeSearch.toLowerCase();
    return ALL_COMMUNES.filter((c: string) => c.toLowerCase().includes(q));
  }, [communeSearch]);

  const healthMap = useMemo(() => {
    const m = new Map<string, typeof healthData[0]>();
    healthData.forEach(h => m.set(h.commune_name, h));
    return m;
  }, [healthData]);

  const aggregatedStats = useMemo(() => {
    if (!editCommunes.length) return null;
    let totalPop = 0, totalAS = 0, totalESS = 0, totalVillages = 0;
    const zonesSante = new Set<string>();
    editCommunes.forEach(c => {
      const h = healthMap.get(c);
      if (h) {
        totalPop += h.population;
        totalAS += h.nb_aires_sante;
        totalESS += h.nb_ess;
        totalVillages += h.nb_villages_avenues;
        zonesSante.add(h.zone_sante_name);
      }
    });
    return { totalPop, totalAS, totalESS, totalVillages, nbZonesSante: zonesSante.size };
  }, [editCommunes, healthMap]);

  // Clear pending delete on unmount
  useEffect(() => {
    return () => { if (deleteTimeoutRef.current) clearTimeout(deleteTimeoutRef.current); };
  }, []);

  const resetSelection = useCallback(() => {
    setSelectedZoneId(null);
    setEditCommunes([]);
    setEditName("");
    setEditDescription("");
    setEditColor("#3B82F6");
    setIsEditing(false);
    setCommuneSearch("");
    setUnitSearch("");
    setPendingDeleteId(null);
  }, []);

  const handleSelectZone = (zone: OperationalZone) => {
    // Toggle: clicking the already-selected zone deselects it
    if (zone.id === selectedZoneId) {
      resetSelection();
      return;
    }
    setSelectedZoneId(zone.id);
    setEditName(zone.name);
    setEditDescription(zone.description || "");
    setEditColor(zone.color);
    setEditCommunes([...zone.communes]);
    setIsEditing(false);
    setPendingDeleteId(null);
  };

  const handleCancelEdit = () => {
    if (!selectedZone) return;
    setEditName(selectedZone.name);
    setEditDescription(selectedZone.description || "");
    setEditColor(selectedZone.color);
    setEditCommunes([...selectedZone.communes]);
    setIsEditing(false);
  };

  const handleCreateZone = async () => {
    if (!newZoneName.trim()) return;
    try {
      const colorIndex = zones.length % ZONE_COLORS.length;
      const zone = await createZone.mutateAsync({
        name: newZoneName.trim(),
        color: ZONE_COLORS[colorIndex],
      });
      setNewZoneName("");
      setIsCreating(false);
      handleSelectZone(zone as OperationalZone);
      toast.success(`Zone "${newZoneName.trim()}" créée`);
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de la création");
    }
  };

  const handleSaveZone = async () => {
    if (!selectedZoneId || !editName.trim()) return;
    // Check if anything actually changed
    if (selectedZone &&
        editName.trim() === selectedZone.name &&
        (editDescription || "") === (selectedZone.description || "") &&
        editColor === selectedZone.color &&
        JSON.stringify([...editCommunes].sort()) === JSON.stringify([...selectedZone.communes].sort())
    ) {
      toast.info("Aucune modification détectée");
      setIsEditing(false);
      return;
    }
    try {
      await updateZone.mutateAsync({
        id: selectedZoneId,
        name: editName.trim(),
        description: editDescription || null,
        color: editColor,
        communes: editCommunes,
      });
      setIsEditing(false);
      toast.success("Zone mise à jour");
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  const handleDeleteZone = async () => {
    if (!selectedZoneId) return;
    // First click: confirm. Second click: delete.
    if (pendingDeleteId !== selectedZoneId) {
      setPendingDeleteId(selectedZoneId);
      if (deleteTimeoutRef.current) clearTimeout(deleteTimeoutRef.current);
      deleteTimeoutRef.current = setTimeout(() => setPendingDeleteId(null), 3000);
      return;
    }
    if (deleteTimeoutRef.current) clearTimeout(deleteTimeoutRef.current);
    const name = selectedZone?.name;
    try {
      await deleteZone.mutateAsync(selectedZoneId);
      resetSelection();
      toast.success(`Zone "${name}" supprimée`);
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  const toggleCommune = (commune: string) => {
    setEditCommunes(prev =>
      prev.includes(commune) ? prev.filter(c => c !== commune) : [...prev, commune]
    );
    if (!isEditing) setIsEditing(true);
  };

  const handleCommuneClick = (communeName: string) => {
    if (!selectedZoneId) {
      toast.info("Sélectionnez ou créez une zone d'abord");
      return;
    }
    toggleCommune(communeName);
  };

  const handleAssignUnit = async (unitId: string) => {
    if (!selectedZoneId) return;
    try {
      await assignUnit.mutateAsync({ zone_id: selectedZoneId, unit_id: unitId });
      toast.success("Unité assignée à la zone");
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  const handleUnassignUnit = async (unitId: string) => {
    if (!selectedZoneId) return;
    try {
      await unassignUnit.mutateAsync({ zone_id: selectedZoneId, unit_id: unitId });
      toast.success("Unité retirée de la zone");
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  // Always use editCommunes for preview so map stays in sync
  const previewZones = useMemo(() => {
    if (!selectedZoneId) return zones;
    return zones.map(z => z.id === selectedZoneId ? { ...z, communes: editCommunes, color: editColor } : z);
  }, [zones, selectedZoneId, editCommunes, editColor]);

  const previewSelectedZone = useMemo(() => {
    if (!selectedZoneId || !selectedZone) return null;
    return { ...selectedZone, communes: editCommunes, color: editColor };
  }, [selectedZone, selectedZoneId, editCommunes, editColor]);

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
            <MapPinned className="w-4 h-4 text-primary" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Zones Opérationnelles</h2>
            <p className="text-[10px] text-muted-foreground">
              {zones.length} zone{zones.length !== 1 ? "s" : ""} configurée{zones.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        <Badge variant="outline" className="text-[10px]">
          <Layers className="w-3 h-3 mr-1" />
          {ALL_COMMUNES.length} communes
        </Badge>
      </div>

      {/* Content */}
      <ResizablePanelGroup direction="horizontal" className="flex-1">
        {/* Left Panel: Zone list + detail */}
        <ResizablePanel defaultSize={35} minSize={25} maxSize={50}>
          <div className="h-full flex flex-col">
            {/* Zone list */}
            <div className="border-b border-border">
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Zones</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0"
                  onClick={() => setIsCreating(true)}
                >
                  <Plus className="w-3.5 h-3.5" />
                </Button>
              </div>

              {isCreating && (
                <div className="px-3 pb-2 flex gap-1.5">
                  <Input
                    value={newZoneName}
                    onChange={e => setNewZoneName(e.target.value)}
                    placeholder="Nom de la zone..."
                    className="h-7 text-xs"
                    onKeyDown={e => e.key === "Enter" && handleCreateZone()}
                    autoFocus
                  />
                  <Button size="sm" className="h-7 px-2" onClick={handleCreateZone} disabled={!newZoneName.trim()}>
                    <Plus className="w-3 h-3" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => { setIsCreating(false); setNewZoneName(""); }}>
                    <X className="w-3 h-3" />
                  </Button>
                </div>
              )}

              <ScrollArea className="max-h-[200px]">
                {isLoading ? (
                  <div className="px-3 py-4 text-xs text-muted-foreground text-center">Chargement...</div>
                ) : zones.length === 0 ? (
                  <div className="px-3 py-6 text-center">
                    <MapPinned className="w-8 h-8 mx-auto text-muted-foreground/30 mb-2" />
                    <p className="text-xs text-muted-foreground">Aucune zone configurée</p>
                    <p className="text-[10px] text-muted-foreground/60 mt-1">Créez votre première zone opérationnelle</p>
                  </div>
                ) : (
                  <div className="px-1.5 pb-1.5">
                    {zones.map(zone => {
                      const unitCount = zoneUnits.filter(zu => zu.zone_id === zone.id).length;
                      return (
                        <button
                          key={zone.id}
                          onClick={() => handleSelectZone(zone)}
                          className={cn(
                            "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left transition-all duration-100",
                            selectedZoneId === zone.id
                              ? "bg-accent text-foreground"
                              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                          )}
                        >
                          <div className="w-3 h-3 rounded-full flex-shrink-0 ring-1 ring-border" style={{ backgroundColor: zone.color }} />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium truncate">{zone.name}</div>
                            <div className="text-[10px] text-muted-foreground">
                              {zone.communes.length} commune{zone.communes.length !== 1 ? "s" : ""} · {unitCount} unité{unitCount !== 1 ? "s" : ""}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </div>

            {/* Zone detail */}
            {selectedZone ? (
              <ScrollArea className="flex-1">
                <div className="p-3 space-y-4">
                  {/* Name & Color */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Détails</span>
                      <div className="flex gap-1">
                        {isEditing && (
                          <>
                            <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={handleCancelEdit}>
                              <Undo2 className="w-3 h-3 mr-1" /> Annuler
                            </Button>
                            <Button size="sm" className="h-6 px-2 text-[10px]" onClick={handleSaveZone}>
                              <Save className="w-3 h-3 mr-1" /> Sauver
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant={pendingDeleteId === selectedZoneId ? "destructive" : "ghost"}
                          className={cn(
                            "h-6 px-2 text-[10px]",
                            pendingDeleteId !== selectedZoneId && "w-6 p-0 text-critical hover:text-critical"
                          )}
                          onClick={handleDeleteZone}
                        >
                          <Trash2 className="w-3 h-3" />
                          {pendingDeleteId === selectedZoneId && <span className="ml-1">Confirmer ?</span>}
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Input
                        value={editName}
                        onChange={e => { setEditName(e.target.value); setIsEditing(true); }}
                        className="h-7 text-xs"
                        placeholder="Nom de la zone"
                      />
                      <Input
                        value={editDescription}
                        onChange={e => { setEditDescription(e.target.value); setIsEditing(true); }}
                        className="h-7 text-xs"
                        placeholder="Description (optionnel)"
                      />
                    </div>

                    {/* Color picker */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-muted-foreground">Couleur :</span>
                      {ZONE_COLORS.map(color => (
                        <button
                          key={color}
                          onClick={() => { setEditColor(color); setIsEditing(true); }}
                          className={cn(
                            "w-5 h-5 rounded-full transition-all border-2",
                            editColor === color ? "border-foreground scale-110" : "border-transparent hover:scale-105"
                          )}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Communes */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                        Communes ({editCommunes.length})
                      </span>
                    </div>
                    <div className="relative">
                      <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                      <Input
                        value={communeSearch}
                        onChange={e => setCommuneSearch(e.target.value)}
                        className="h-7 text-xs pl-7"
                        placeholder="Rechercher..."
                      />
                    </div>
                    <div className="space-y-0.5 max-h-[180px] overflow-y-auto">
                      {filteredCommunes.map((commune: string) => {
                        const isChecked = editCommunes.includes(commune);
                        const assignedTo = communeAssignments.get(commune);
                        return (
                          <label
                            key={commune}
                            className={cn(
                              "flex items-center gap-2 px-2 py-1 rounded-md cursor-pointer transition-colors text-xs",
                              isChecked ? "bg-accent/60 text-foreground" : "hover:bg-accent/30 text-muted-foreground"
                            )}
                          >
                            <Checkbox
                              checked={isChecked}
                              onCheckedChange={() => toggleCommune(commune)}
                              className="h-3.5 w-3.5"
                            />
                            <div className="flex-1 min-w-0">
                              <span>{commune}</span>
                              {isChecked && (() => {
                                const h = healthMap.get(commune);
                                if (!h) return null;
                                return (
                                  <div className="text-[9px] text-muted-foreground mt-0.5 animate-fade-in">
                                    <span className="text-amber-400">{h.population.toLocaleString("fr-FR")} hab.</span>
                                    {" · "}
                                    <span className="text-blue-400">{h.nb_aires_sante} AS</span>
                                    {" · "}
                                    <span className="text-emerald-400">{h.nb_ess} ESS</span>
                                  </div>
                                );
                              })()}
                            </div>
                            {assignedTo && !isChecked && (
                              <span className="text-[9px] text-warning flex items-center gap-0.5">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                {assignedTo}
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Aggregated Health Stats */}
                  {aggregatedStats && (
                    <div className="space-y-2 animate-fade-in">
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                        <Heart className="w-3 h-3" /> Données sanitaires
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-amber-500/10 rounded-md px-2.5 py-2 border border-amber-500/20">
                          <div className="text-[10px] text-amber-400 font-medium">Population</div>
                          <div className="text-sm font-bold text-foreground">{aggregatedStats.totalPop.toLocaleString("fr-FR")}</div>
                        </div>
                        <div className="bg-blue-500/10 rounded-md px-2.5 py-2 border border-blue-500/20">
                          <div className="text-[10px] text-blue-400 font-medium">Aires de Santé</div>
                          <div className="text-sm font-bold text-foreground">{aggregatedStats.totalAS}</div>
                        </div>
                        <div className="bg-emerald-500/10 rounded-md px-2.5 py-2 border border-emerald-500/20">
                          <div className="text-[10px] text-emerald-400 font-medium">ESS</div>
                          <div className="text-sm font-bold text-foreground">{aggregatedStats.totalESS}</div>
                        </div>
                        <div className="bg-purple-500/10 rounded-md px-2.5 py-2 border border-purple-500/20">
                          <div className="text-[10px] text-purple-400 font-medium">Avenues</div>
                          <div className="text-sm font-bold text-foreground">{aggregatedStats.totalVillages.toLocaleString("fr-FR")}</div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Units */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Unités assignées ({zoneUnitIds.size})
                    </span>

                    {/* Assigned units */}
                    {zoneUnitIds.size > 0 && (
                      <div className="space-y-0.5">
                        {Array.from(zoneUnitIds).map((unitId, idx) => {
                          const unit = dbUnits.find(u => u.id === unitId);
                          if (!unit) return null;
                          return (
                            <div
                              key={unitId}
                              className="flex items-center justify-between px-2 py-1.5 rounded-md bg-accent/40 animate-fade-in"
                              style={{ animationDelay: `${idx * 50}ms` }}
                            >
                              <div className="flex items-center gap-2">
                                <Truck className="w-3 h-3 text-muted-foreground" />
                                <span className="text-xs font-medium">{unit.callsign}</span>
                                <span className="text-[10px] text-muted-foreground">{unit.agent_name}</span>
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-5 w-5 p-0 text-critical hover:text-critical"
                                onClick={() => handleUnassignUnit(unitId)}
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Add unit — show unassigned units directly + search */}
                    <div className="relative">
                      <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                      <Input
                        value={unitSearch}
                        onChange={e => setUnitSearch(e.target.value)}
                        className="h-7 text-xs pl-7"
                        placeholder="Rechercher une unité..."
                      />
                    </div>
                    {(() => {
                      const unassigned = filteredUnits.filter(u => !zoneUnitIds.has(u.id));
                      if (unassigned.length === 0) return (
                        <div className="text-[10px] text-muted-foreground text-center py-2">Aucune unité disponible</div>
                      );
                      return (
                        <div className="space-y-0.5 max-h-[160px] overflow-y-auto border border-border rounded-md p-1">
                          {unassigned.slice(0, 12).map(unit => {
                            const existingZone = allAssignedUnits.get(unit.id);
                            return (
                              <button
                                key={unit.id}
                                onClick={() => handleAssignUnit(unit.id)}
                                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent/50 transition-colors text-left"
                              >
                                <Truck className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <span className="text-xs font-medium">{unit.callsign}</span>
                                  <span className="text-[10px] text-muted-foreground ml-1.5">{unit.agent_name}</span>
                                </div>
                                {existingZone && (
                                  <span className="text-[9px] text-warning flex items-center gap-0.5 flex-shrink-0">
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    {existingZone}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </ScrollArea>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div>
                  <MapPinned className="w-10 h-10 mx-auto text-muted-foreground/20 mb-3" />
                  <p className="text-xs text-muted-foreground">Sélectionnez une zone</p>
                  <p className="text-[10px] text-muted-foreground/60 mt-1">ou créez-en une nouvelle</p>
                </div>
              </div>
            )}
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* Right Panel: Map */}
        <ResizablePanel defaultSize={65} minSize={40}>
          <div className="h-full p-2">
            <ZoneMapPreview
              zones={previewZones}
              selectedZone={previewSelectedZone}
              onCommuneClick={handleCommuneClick}
              healthData={healthData}
            />
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
