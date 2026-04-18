/**
 * ============================================================================
 * StructuresModule — Gestion des Structures (Panneaux Redimensionnables)
 * ============================================================================
 * 
 * CRUD pour les structures sanitaires et sécuritaires.
 * Utilise react-resizable-panels pour permettre le redimensionnement
 * des panneaux (liste / détails / création).
 * 
 * CONNEXION BACKEND :
 * - Liste : GET /api/structures
 * - Création : POST /api/structures
 * - Mise à jour : PATCH /api/structures/:id
 * - Suppression : DELETE /api/structures/:id
 * ============================================================================
 */

import { useState, useEffect } from "react";
import {
  type StructureType, type UrgencyCategory,
  structureTypeLabels, urgencyCategoryLabels,
} from "@/types/models";
import { useStructures, useCreateStructure, useDeleteStructure, useUpdateStructure, type DBStructure } from "@/hooks/useSupabaseData";
import {
  Search, Building2, MapPin, Phone, Clock, Plus, X, Bed, Star,
  Stethoscope, Shield, Flame, Siren, Pill, Baby, Check, Edit2, Save, Trash2, GripVertical, Loader2,
  Eye, EyeOff, Copy, Send, Key,
} from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { CopyableCoordinates } from "./CopyableCoordinates";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { generatePIN, generateUniqueAgentId } from "@/lib/credentials";
import { toast } from "sonner";

/** Parse a coordinate string, accepting both comma and dot as decimal separator */
function parseCoord(raw: string): number | undefined {
  const cleaned = raw.trim().replace(",", ".");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return undefined;
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? undefined : parsed;
}

/** Validate a phone number for DRC — must be +243, 0xx, or 243xx */
function isValidDRCPhone(phone: string): boolean {
  const n = phone.trim().replace(/\s+/g, "");
  if (n.startsWith("+243") || n.startsWith("243") || n.startsWith("0")) return true;
  return false;
}

const typeIcons: Record<StructureType, React.ElementType> = {
  hopital: Building2, centre_sante: Stethoscope, maternite: Baby,
  pharmacie: Pill, police: Shield, pompier: Flame, base_emu: Siren,
};

const typeColors: Record<StructureType, string> = {
  hopital: "text-primary", centre_sante: "text-success", maternite: "text-pink-400",
  pharmacie: "text-emerald-400", police: "text-police", pompier: "text-pompier", base_emu: "text-medical",
};

const typeBg: Record<StructureType, string> = {
  hopital: "bg-primary/10", centre_sante: "bg-success/10", maternite: "bg-pink-400/10",
  pharmacie: "bg-emerald-400/10", police: "bg-police/10", pompier: "bg-pompier/10", base_emu: "bg-medical/10",
};

export function StructuresModule({ onViewOnRadar }: { onViewOnRadar?: (structure: any) => void }) {
  const { data: dbStructures = [] } = useStructures();
  const createStructureMutation = useCreateStructure();
  const deleteStructureMutation = useDeleteStructure();
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [selectedStructure, setSelectedStructure] = useState<DBStructure | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newStructure, setNewStructure] = useState<Partial<DBStructure>>({
    type: "hopital", specialties: [], equipment: [], is_open: true, operating_hours: "24h/24", capacity: 0,
  });
  const [newEquipment, setNewEquipment] = useState("");

  const filtered = dbStructures.filter(s => {
    const matchSearch = s.name.toLowerCase().includes(search.toLowerCase()) || s.address.toLowerCase().includes(search.toLowerCase());
    const matchType = filterType === "all" || s.type === filterType;
    return matchSearch && matchType;
  });

  const handleCreateStructure = () => {
    if (!newStructure.name || !newStructure.address || !newStructure.phone) return;
    if (newStructure.lat == null || newStructure.lng == null) return;
    if (newStructure.lat < -90 || newStructure.lat > 90 || newStructure.lng < -180 || newStructure.lng > 180) return;
    createStructureMutation.mutate({
      name: newStructure.name!,
      type: newStructure.type || "hopital",
      lat: newStructure.lat,
      lng: newStructure.lng,
      address: newStructure.address!,
      phone: newStructure.phone!,
      capacity: newStructure.capacity || 0,
      available_beds: newStructure.available_beds || 0,
      operating_hours: newStructure.operating_hours || "24h/24",
      specialties: newStructure.specialties || [],
      equipment: newStructure.equipment || [],
      is_open: newStructure.is_open ?? true,
      contact_person: newStructure.contact_person || "",
      email: (newStructure as any).email || null,
    } as any, {
      onSuccess: () => {
        toast.success("Structure créée avec succès ✓");
        setShowCreateForm(false);
        setNewStructure({ type: "hopital", specialties: [], equipment: [], is_open: true, operating_hours: "24h/24", capacity: 0 });
      },
      onError: (err: any) => {
        toast.error(`Erreur lors de la création : ${err.message}`);
      },
    });
  };

  const toggleSpecialty = (spec: UrgencyCategory) => {
    setNewStructure(prev => {
      const specs = (prev.specialties || []) as UrgencyCategory[];
      return { ...prev, specialties: specs.includes(spec) ? specs.filter(s => s !== spec) : [...specs, spec] };
    });
  };

  const addEquipment = () => {
    if (!newEquipment.trim()) return;
    setNewStructure(prev => ({ ...prev, equipment: [...(prev.equipment || []), newEquipment.trim()] }));
    setNewEquipment("");
  };

  const handleDeleteStructure = (id: string) => {
    deleteStructureMutation.mutate(id);
    setSelectedStructure(null);
  };

  return (
    <div className="h-full">
      <ResizablePanelGroup direction="horizontal">
        {/* ── Panneau gauche : Liste des structures ── */}
        <ResizablePanel defaultSize={55} minSize={35}>
          <div className="h-full flex flex-col">
            <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs font-semibold text-foreground">Structures Sanitaires & Sécuritaires</h2>
                  <InfoTip content="Registre des hôpitaux, centres de santé, maternités, pharmacies et bases opérationnelles. Inclut la capacité en lits, les spécialités, les horaires et les équipements disponibles." side="bottom" />
                </div>
                <p className="text-[9px] text-muted-foreground mt-0.5">{dbStructures.length} structures enregistrées</p>
              </div>
              <button onClick={() => { setShowCreateForm(true); setSelectedStructure(null); setEditing(false); }}
                className="flex items-center gap-1 px-2.5 py-1 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                <Plus className="w-3 h-3" /> Nouvelle Structure
              </button>
            </div>

            <div className="px-3 py-1.5 border-b border-border flex items-center gap-1 flex-wrap flex-shrink-0">
              {(["all", "hopital", "centre_sante", "maternite", "pharmacie", "police", "pompier", "base_emu"] as const).map(type => (
                <button key={type} onClick={() => setFilterType(type)}
                  className={cn("px-1.5 py-0.5 text-[9px] transition-colors font-medium",
                    filterType === type ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                  )}>{type === "all" ? "Tous" : structureTypeLabels[type]}</button>
              ))}
            </div>

            <div className="px-3 py-1.5 border-b border-border flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                <input type="text" placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
                  className="w-full pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="p-2.5 space-y-1.5">
                {filtered.map(structure => {
                  const Icon = typeIcons[structure.type];
                  const isSelected = selectedStructure?.id === structure.id;
                  const hasAccess = !!structure.linked_user_id;
                  return (
                    <div key={structure.id}
                      onClick={() => { setSelectedStructure(structure); setShowCreateForm(false); setEditing(false); }}
                      className={cn("border p-2.5 cursor-pointer transition-all",
                        isSelected ? "border-primary/50 bg-primary/5" : "border-border hover:border-primary/20 hover:bg-accent/30"
                      )}>
                      <div className="flex items-start gap-2.5">
                        <div className={cn("w-7 h-7 flex items-center justify-center flex-shrink-0", typeBg[structure.type])}>
                          <Icon className={cn("w-3.5 h-3.5", typeColors[structure.type])} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <div className="text-[11px] font-medium text-foreground truncate">{structure.name}</div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {hasAccess ? (
                                <span className="text-[7px] px-1 py-0.5 bg-success/10 text-success font-semibold uppercase">Accès</span>
                              ) : (
                                <span className="text-[7px] px-1 py-0.5 bg-muted text-muted-foreground font-semibold uppercase">Sans accès</span>
                              )}
                              <div className={cn("w-1.5 h-1.5 rounded-full", structure.is_open ? "bg-success" : "bg-critical")} />
                            </div>
                          </div>
                          <div className="text-[9px] text-muted-foreground mt-0.5">{structureTypeLabels[structure.type]} · {structure.address}</div>
                          <div className="flex items-center gap-2.5 mt-1 text-[9px] text-muted-foreground">
                            <span className="flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />{structure.operating_hours}</span>
                            {structure.available_beds !== undefined && (
                              <span className="flex items-center gap-0.5"><Bed className="w-2.5 h-2.5" />{structure.available_beds} lits</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-0.5 mt-1.5">
                            {structure.specialties.slice(0, 3).map(s => (
                              <span key={s} className="text-[8px] px-1 py-0.5 bg-accent text-muted-foreground">{urgencyCategoryLabels[s]}</span>
                            ))}
                            {structure.specialties.length > 3 && (
                              <span className="text-[8px] px-1 py-0.5 bg-accent text-muted-foreground">+{structure.specialties.length - 3}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* ── Panneau droit : Détail ou Création (redimensionnable) ── */}
        <ResizablePanel defaultSize={45} minSize={25}>
          <div className="h-full bg-card flex flex-col overflow-hidden">
            {showCreateForm ? (
              <div className="flex flex-col h-full overflow-y-auto">
                <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Créer une Structure</div>
                  <button onClick={() => setShowCreateForm(false)} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-3">
                  <div>
                    <label className="text-[9px] text-muted-foreground mb-1 block">Type *</label>
                    <div className="grid grid-cols-2 gap-1">
                      {(Object.keys(structureTypeLabels) as StructureType[]).map(type => (
                        <button key={type} onClick={() => setNewStructure(p => ({ ...p, type }))}
                          className={cn("px-2 py-1 text-[9px] font-medium border transition-colors",
                            newStructure.type === type ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground"
                          )}>{structureTypeLabels[type]}</button>
                      ))}
                    </div>
                  </div>
                  <InputField label="Nom *" value={newStructure.name || ""} onChange={v => setNewStructure(p => ({ ...p, name: v }))} placeholder="Hôpital Général" />
                  <InputField label="Adresse *" value={newStructure.address || ""} onChange={v => setNewStructure(p => ({ ...p, address: v }))} placeholder="Av. de l'Hôpital, Gombe" />
                  <InputField label="Téléphone *" value={newStructure.phone || ""} onChange={v => setNewStructure(p => ({ ...p, phone: v }))} placeholder="+243 81 55 91 00" />
                  <InputField label="Email" value={(newStructure as any).email || ""} onChange={v => setNewStructure(p => ({ ...p, email: v } as any))} placeholder="contact@hopital.cd" />
                  <InputField label="Contact" value={newStructure.contact_person || ""} onChange={v => setNewStructure(p => ({ ...p, contact_person: v }))} placeholder="Dr. Mwamba" />
                  <InputField label="Horaires" value={newStructure.operating_hours || ""} onChange={v => setNewStructure(p => ({ ...p, operating_hours: v }))} placeholder="24h/24" />
                  
                  {/* GPS — text inputs for full precision WGS84 */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[9px] text-muted-foreground mb-0.5 block">Latitude (-90 à 90)</label>
                      <input type="text" inputMode="decimal" value={newStructure.lat != null ? String(newStructure.lat) : ""} onChange={e => {
                        const raw = e.target.value;
                        if (raw.trim() === "" || raw.trim() === "-" || raw.trim() === "," || raw.trim() === ".") { setNewStructure(p => ({ ...p, lat: undefined as any })); return; }
                        const parsed = parseCoord(raw);
                        if (parsed !== undefined) setNewStructure(p => ({ ...p, lat: parsed }));
                      }}
                        placeholder="-4.312045"
                        className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border font-mono focus:outline-none focus:ring-1 focus:ring-primary" />
                      {newStructure.lat != null && (newStructure.lat < -90 || newStructure.lat > 90) && (
                        <span className="text-[8px] text-critical">Latitude invalide</span>
                      )}
                    </div>
                    <div>
                      <label className="text-[9px] text-muted-foreground mb-0.5 block">Longitude (-180 à 180)</label>
                      <input type="text" inputMode="decimal" value={newStructure.lng != null ? String(newStructure.lng) : ""} onChange={e => {
                        const raw = e.target.value;
                        if (raw.trim() === "" || raw.trim() === "-" || raw.trim() === "," || raw.trim() === ".") { setNewStructure(p => ({ ...p, lng: undefined as any })); return; }
                        const parsed = parseCoord(raw);
                        if (parsed !== undefined) setNewStructure(p => ({ ...p, lng: parsed }));
                      }}
                        placeholder="15.318024"
                        className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border font-mono focus:outline-none focus:ring-1 focus:ring-primary" />
                      {newStructure.lng != null && (newStructure.lng < -180 || newStructure.lng > 180) && (
                        <span className="text-[8px] text-critical">Longitude invalide</span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[9px] text-muted-foreground mb-0.5 block">Capacité</label>
                      <input type="number" value={newStructure.capacity || 0} onChange={e => setNewStructure(p => ({ ...p, capacity: Number(e.target.value) }))}
                        className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-primary" />
                    </div>
                    <div>
                      <label className="text-[9px] text-muted-foreground mb-0.5 block">Lits dispo</label>
                      <input type="number" value={newStructure.available_beds || 0} onChange={e => setNewStructure(p => ({ ...p, available_beds: Number(e.target.value) }))}
                        className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-primary" />
                    </div>
                  </div>

                  <div>
                    <label className="text-[9px] text-muted-foreground mb-1 block">Spécialités</label>
                    <div className="flex flex-wrap gap-0.5">
                      {(Object.keys(urgencyCategoryLabels) as UrgencyCategory[]).map(spec => {
                        const selected = ((newStructure.specialties || []) as UrgencyCategory[]).includes(spec);
                        return (
                          <button key={spec} onClick={() => toggleSpecialty(spec)}
                            className={cn("text-[9px] px-1.5 py-0.5 border transition-colors flex items-center gap-0.5",
                              selected ? "bg-primary/10 text-primary border-primary/30" : "border-border text-muted-foreground"
                            )}>
                            {selected && <Check className="w-2 h-2" />}
                            {urgencyCategoryLabels[spec]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-[9px] text-muted-foreground mb-1 block">Équipements</label>
                    <div className="flex gap-1.5 mb-1.5">
                      <input type="text" value={newEquipment} onChange={e => setNewEquipment(e.target.value)}
                        onKeyDown={e => e.key === "Enter" && addEquipment()} placeholder="Scanner, Bloc..."
                        className="flex-1 px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-primary" />
                      <button onClick={addEquipment} className="px-2 py-1 bg-accent text-foreground text-[10px] hover:bg-accent/80"><Plus className="w-3 h-3" /></button>
                    </div>
                    <div className="flex flex-wrap gap-0.5">
                      {(newStructure.equipment || []).map((eq, i) => (
                        <span key={i} className="text-[9px] px-1.5 py-0.5 bg-accent text-foreground border border-border flex items-center gap-0.5">
                          {eq}
                          <button onClick={() => setNewStructure(p => ({ ...p, equipment: (p.equipment || []).filter((_, j) => j !== i) }))} className="hover:text-critical"><X className="w-2 h-2" /></button>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button onClick={() => setNewStructure(p => ({ ...p, is_open: !p.is_open }))}
                      className={cn("w-7 h-4 transition-colors relative", newStructure.is_open ? "bg-success" : "bg-muted")}>
                      <div className={cn("w-3 h-3 bg-foreground absolute top-0.5 transition-all", newStructure.is_open ? "left-3.5" : "left-0.5")} />
                    </button>
                    <span className="text-[10px] text-foreground">Ouverte</span>
                  </div>
                </div>
                <div className="p-3 border-t border-border flex-shrink-0">
                  <button onClick={handleCreateStructure}
                    disabled={!newStructure.name || !newStructure.address || !newStructure.phone}
                    className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold transition-colors",
                      newStructure.name && newStructure.address && newStructure.phone
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "bg-muted text-muted-foreground cursor-not-allowed"
                    )}><Plus className="w-3 h-3" /> Enregistrer</button>
                </div>
              </div>
            ) : selectedStructure ? (
              <StructureDetail
                structure={selectedStructure}
                onClose={() => setSelectedStructure(null)}
                onDelete={() => handleDeleteStructure(selectedStructure.id)}
                onViewOnRadar={onViewOnRadar}
              />
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div>
                  <Building2 className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
                  <p className="text-[10px] text-muted-foreground">Sélectionnez une structure</p>
                  <p className="text-[9px] text-muted-foreground/60 mt-1">Redimensionnez les panneaux en tirant la poignée</p>
                </div>
              </div>
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function StructureDetail({ structure, onClose, onDelete, onViewOnRadar }: { structure: DBStructure; onClose: () => void; onDelete: () => void; onViewOnRadar?: (structure: DBStructure) => void }) {
  const Icon = typeIcons[structure.type];
  const updateStructureMutation = useUpdateStructure();
  const { operator } = useAuth();
  const userRole = operator?.role;

  // Role checks
  const canEdit = ["admin", "superviseur", "operateur"].includes(userRole || "");
  const canDelete = ["admin", "superviseur"].includes(userRole || "");
  const canGenerateAccess = ["admin", "superviseur", "operateur"].includes(userRole || "");

  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<Partial<DBStructure>>({});
  const [generatedCreds, setGeneratedCreds] = useState<{ loginId: string; pinCode: string } | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [linkedLoginId, setLinkedLoginId] = useState<string | null>(null);
  const [linkedPinCode, setLinkedPinCode] = useState<string | null>(null);
  const [linkedStatus, setLinkedStatus] = useState<string | null>(null);
  const [linkedLastSeen, setLinkedLastSeen] = useState<string | null>(null);
  const [showStructurePin, setShowStructurePin] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [copiedStructField, setCopiedStructField] = useState<string | null>(null);

  const handleStructCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedStructField(field);
    setTimeout(() => setCopiedStructField(null), 2000);
  };

  // Fetch linked user credentials + status from DB
  useEffect(() => {
    if (!structure.linked_user_id) { setLinkedLoginId(null); setLinkedPinCode(null); setLinkedStatus(null); setLinkedLastSeen(null); return; }
    supabase.from("users_directory").select("agent_login_id, pin_code, status, last_seen_at").eq("id", structure.linked_user_id).maybeSingle()
      .then(({ data }) => {
        setLinkedLoginId(data?.agent_login_id || null);
        setLinkedPinCode(data?.pin_code || null);
        setLinkedStatus(data?.status || null);
        setLinkedLastSeen(data?.last_seen_at || null);
      });
  }, [structure.linked_user_id]);

  const startEditing = () => {
    setEditing(true);
    setEditData({
      name: structure.name,
      short_name: structure.short_name,
      official_name: structure.official_name,
      type: structure.type,
      address: structure.address,
      phone: structure.phone,
      operating_hours: structure.operating_hours,
      contact_person: structure.contact_person,
      capacity: structure.capacity,
      available_beds: structure.available_beds,
      is_open: structure.is_open,
      lat: structure.lat,
      lng: structure.lng,
      specialties: structure.specialties ? [...structure.specialties] : [],
      equipment: structure.equipment ? [...structure.equipment] : [],
      email: (structure as any).email || "",
    } as any);
  };

  const saveEdits = () => {
    updateStructureMutation.mutate({ id: structure.id, ...editData } as any, {
      onSuccess: () => setEditing(false),
    });
  };

  const toggleEditSpecialty = (spec: string) => {
    setEditData(prev => {
      const specs = (prev.specialties || []) as string[];
      return { ...prev, specialties: specs.includes(spec) ? specs.filter(s => s !== spec) : [...specs, spec] };
    });
  };

  const [editEquipInput, setEditEquipInput] = useState("");
  const addEditEquipment = () => {
    if (!editEquipInput.trim()) return;
    setEditData(prev => ({ ...prev, equipment: [...(prev.equipment || []), editEquipInput.trim()] }));
    setEditEquipInput("");
  };

  // Using shared generateUniqueAgentId from credentials util

  const handleGenerateAccess = async () => {
    if (structure.phone && !isValidDRCPhone(structure.phone)) {
      toast.error("Numéro invalide. Le préfixe doit être +243 pour la RDC.");
      return;
    }

    setAccessLoading(true);
    try {
      // Guard against double generation (concurrent clicks)
      const { data: freshStructure } = await supabase
        .from("health_structures")
        .select("linked_user_id")
        .eq("id", structure.id)
        .single();
      if (freshStructure?.linked_user_id) {
        toast.error("Cette structure a déjà des accès générés.");
        setAccessLoading(false);
        return;
      }

      const loginId = await generateUniqueAgentId();
      const pinCode = generatePIN();
      const structureEmail = (structure as any).email;
      const authEmail = structureEmail || `structure-${loginId}@etoilebleue.internal`;

      // 1. Create auth user via create-user Edge Function (unified call)
      const createData = await (async () => {
        const { invokeCreateUser } = await import("@/lib/createUserAccount");
        return invokeCreateUser({
          email: authEmail,
          full_name: structure.name,
          role: "hopital",
          structure_id: structure.id,
        });
      })();

      if (!createData?.success) {
        throw new Error(createData?.error || "Erreur lors de la création du compte");
      }

      const authUserId = createData.user_id;

      // 2. Wait for handle_new_user trigger then update with agent credentials
      await new Promise(r => setTimeout(r, 800));

      const { data: dirEntry } = await supabase
        .from("users_directory")
        .select("id")
        .eq("auth_user_id", authUserId)
        .maybeSingle();

      if (!dirEntry) throw new Error("Entrée utilisateur non trouvée après création");

      const { error: updateError } = await supabase
        .from("users_directory")
        .update({
          agent_login_id: loginId,
          pin_code: pinCode,
          phone: structure.phone || null,
          credentials_sent: true,
          status: "offline",
        } as any)
        .eq("id", dirEntry.id);

      if (updateError) throw updateError;

      // 3. Link structure to user (create-user already does this via structure_id, but ensure)
      await supabase
        .from("health_structures")
        .update({ linked_user_id: dirEntry.id })
        .eq("id", structure.id);

      setGeneratedCreds({ loginId, pinCode });
      setLinkedLoginId(loginId);
      setLinkedPinCode(pinCode);
      toast.success(`Accès générés pour ${structure.name}. ID: ${loginId}`);

      // 4. Send credentials via SMS/Email
      supabase.functions.invoke("send-credentials", {
        body: {
          full_name: structure.name,
          phone: structure.phone,
          email: structureEmail || undefined,
          agent_login_id: loginId,
          pin_code: pinCode,
          role: "hopital",
        },
      }).then(r => {
        if (r.data?.sms_error) toast.error(`SMS non envoyé : ${r.data.sms_error}`);
        else if (r.data?.sms_sent) toast.success("SMS d'accès envoyé à la structure ✓");
        if (r.data?.email_error) toast.error(`Email non envoyé : ${r.data.email_error}`);
        else if (r.data?.email_sent) toast.success("Email d'accès envoyé ✓");
        if (!r.data?.sms_sent && !r.data?.email_sent) toast.info("Accès créés mais aucun SMS/email envoyé. Communiquez les accès manuellement.");
      });
    } catch (err: any) {
      console.error("Access generation error:", err);
      toast.error(`Erreur lors de la génération des accès : ${err.message}`);
    } finally {
      setAccessLoading(false);
    }
  };

  const handleResetPin = async () => {
    if (!structure.linked_user_id) return;
    setResetLoading(true);
    try {
      const newPin = generatePIN();
      const { error } = await supabase.from("users_directory").update({ pin_code: newPin }).eq("id", structure.linked_user_id);
      if (error) throw error;
      setGeneratedCreds({ loginId: linkedLoginId || "—", pinCode: newPin });
      setLinkedPinCode(newPin);
      toast.success("Code PIN réinitialisé ✓");
    } catch (err: any) {
      console.error("Pin reset error:", err);
      toast.error("Erreur lors de la réinitialisation");
    } finally {
      setResetLoading(false);
    }
  };

  const handleResendCredentials = async () => {
    if (!linkedLoginId || !linkedPinCode) return;
    setResendLoading(true);
    try {
      const { data } = await supabase.functions.invoke("send-credentials", {
        body: {
          full_name: structure.name,
          phone: structure.phone,
          email: (structure as any).email || undefined,
          agent_login_id: linkedLoginId,
          pin_code: linkedPinCode,
          role: "hopital",
        },
      });
      if (data?.sms_sent) toast.success("SMS d'accès renvoyé ✓");
      else if (data?.sms_error) toast.error(`SMS non envoyé : ${data.sms_error}`);
      if (data?.email_sent) toast.success("Email d'accès renvoyé ✓");
      if (!data?.sms_sent && !data?.email_sent) toast.info("Aucun SMS/email envoyé. Communiquez les accès manuellement.");
    } catch (err: any) {
      toast.error(`Erreur : ${err.message}`);
    } finally {
      setResendLoading(false);
    }
  };

  const formatLastSeen = (dateStr: string | null) => {
    if (!dateStr) return null;
    const diff = Date.now() - new Date(dateStr).getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "à l'instant";
    if (minutes < 60) return `il y a ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `il y a ${hours}h`;
    return `il y a ${Math.floor(hours / 24)}j`;
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <div className="p-3 border-b border-border flex-shrink-0">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Fiche de la Structure</div>
          <div className="flex items-center gap-1">
            {canEdit && !editing && (
              <button onClick={startEditing} className="p-1 hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors" title="Modifier">
                <Edit2 className="w-3 h-3" />
              </button>
            )}
            {editing && (
              <button onClick={saveEdits} className="p-1 hover:bg-success/10 text-muted-foreground hover:text-success transition-colors" title="Sauvegarder">
                <Save className="w-3 h-3" />
              </button>
            )}
            {canDelete && (
              <button onClick={onDelete} className="p-1 hover:bg-critical/10 text-muted-foreground hover:text-critical transition-colors" title="Supprimer">
                <Trash2 className="w-3 h-3" />
              </button>
            )}
            {editing && (
              <button onClick={() => setEditing(false)} className="p-1 hover:bg-accent text-muted-foreground" title="Annuler">
                <X className="w-3 h-3" />
              </button>
            )}
            {!editing && (
              <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <div className={cn("w-8 h-8 flex items-center justify-center", typeBg[structure.type])}>
            <Icon className={cn("w-4 h-4", typeColors[structure.type])} />
          </div>
          <div className="flex-1 min-w-0">
            {editing ? (
              <input value={editData.name || ""} onChange={e => setEditData(p => ({ ...p, name: e.target.value }))}
                className="w-full text-sm font-semibold bg-muted text-foreground border border-border px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-primary" />
            ) : (
              <div className="text-sm font-semibold text-foreground">{structure.name}</div>
            )}
            {structure.short_name && !editing && (
              <div className="text-[9px] text-muted-foreground font-mono">{structure.short_name}</div>
            )}
            <div className={cn("text-[9px] font-medium", typeColors[structure.type])}>{structureTypeLabels[structure.type]}</div>
          </div>
        </div>
      </div>

      {/* ═══ Access Management — TOP of detail ═══ */}
      {!editing && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
            <Key className="w-3 h-3" /> Accès Structure
          </div>
          {(generatedCreds || structure.linked_user_id) ? (
            <div className="space-y-2 p-2 bg-muted/50 border border-border">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5">
                  <div className={cn("w-1.5 h-1.5 rounded-full", linkedStatus === "online" ? "bg-success" : "bg-muted-foreground/40")} />
                  <span className={cn("text-[9px] font-bold uppercase", linkedStatus === "online" ? "text-success" : "text-muted-foreground")}>
                    {linkedStatus === "online" ? "En ligne" : "Hors ligne"}
                  </span>
                </div>
                {linkedLastSeen && (
                  <span className="text-[8px] text-muted-foreground">Dernière activité : {formatLastSeen(linkedLastSeen)}</span>
                )}
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[9px] text-muted-foreground">ID Agent</div>
                  <div className="text-xs font-mono text-foreground flex items-center gap-1">
                    {generatedCreds?.loginId || linkedLoginId || "—"}
                    <button onClick={() => handleStructCopy(generatedCreds?.loginId || linkedLoginId || "", "struct-id")} className="text-muted-foreground hover:text-foreground">
                      {copiedStructField === "struct-id" ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-muted-foreground">Code PIN</div>
                  <div className="text-xs font-mono text-foreground flex items-center gap-1">
                    {showStructurePin ? (generatedCreds?.pinCode || linkedPinCode || "—") : "••••••"}
                    <button onClick={() => setShowStructurePin(!showStructurePin)} className="text-muted-foreground hover:text-foreground">
                      {showStructurePin ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <button onClick={() => handleStructCopy(generatedCreds?.pinCode || linkedPinCode || "", "struct-pin")} className="text-muted-foreground hover:text-foreground">
                      {copiedStructField === "struct-pin" ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              </div>
              {canGenerateAccess && (
                <div className="flex gap-1.5 mt-1">
                  <button onClick={handleResetPin} disabled={resetLoading}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-[9px] font-semibold bg-warning/10 text-warning hover:bg-warning/20 transition-colors">
                    {resetLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                    Réinitialiser PIN
                  </button>
                  <button onClick={handleResendCredentials} disabled={resendLoading}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-[9px] font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-colors">
                    {resendLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                    Renvoyer accès
                  </button>
                </div>
              )}
            </div>
          ) : canGenerateAccess ? (
            <button onClick={handleGenerateAccess} disabled={accessLoading}
              className="w-full flex items-center justify-center gap-1.5 px-2 py-2 text-[10px] font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-colors border border-primary/20">
              {accessLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Key className="w-3 h-3" />}
              Générer les accès application
            </button>
          ) : (
            <div className="p-2 bg-muted/30 border border-border text-center">
              <div className="text-[9px] text-muted-foreground">Aucun accès configuré</div>
              <div className="text-[8px] text-muted-foreground/60 mt-0.5">Les accès sont gérés par un admin ou superviseur</div>
            </div>
          )}
        </div>
      )}
      {editing && (
        <div className="p-3 border-b border-border space-y-1.5">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Noms</div>
          <InputField label="Nom court" value={editData.short_name || ""} onChange={v => setEditData(p => ({ ...p, short_name: v }))} placeholder="HGK" />
          <InputField label="Nom officiel" value={editData.official_name || ""} onChange={v => setEditData(p => ({ ...p, official_name: v }))} placeholder="Hôpital Général de Kinshasa" />
        </div>
      )}

      {/* Official name display (read mode) */}
      {!editing && structure.official_name && (
        <div className="px-3 py-1.5 border-b border-border">
          <div className="text-[9px] text-muted-foreground">Nom officiel</div>
          <div className="text-[10px] text-foreground">{structure.official_name}</div>
        </div>
      )}

      {/* Type/category edit */}
      {editing && (
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Type / Catégorie</div>
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(structureTypeLabels) as StructureType[]).map(type => (
              <button key={type} onClick={() => setEditData(p => ({ ...p, type }))}
                className={cn("px-2 py-1 text-[9px] font-medium border transition-colors",
                  editData.type === type ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground"
                )}>{structureTypeLabels[type]}</button>
            ))}
          </div>
        </div>
      )}

      <div className="p-3 border-b border-border space-y-1.5 text-xs">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Informations</div>
        {editing ? (
          <div className="space-y-1.5">
            <InputField label="Adresse" value={editData.address || ""} onChange={v => setEditData(p => ({ ...p, address: v }))} placeholder="Av. de l'Hôpital" />
            <InputField label="Téléphone" value={editData.phone || ""} onChange={v => setEditData(p => ({ ...p, phone: v }))} placeholder="+243..." />
            <InputField label="Email" value={(editData as any).email || ""} onChange={v => setEditData(p => ({ ...p, email: v } as any))} placeholder="contact@hopital.cd" />
            <InputField label="Horaires" value={editData.operating_hours || ""} onChange={v => setEditData(p => ({ ...p, operating_hours: v }))} placeholder="24h/24" />
            <InputField label="Contact" value={editData.contact_person || ""} onChange={v => setEditData(p => ({ ...p, contact_person: v }))} placeholder="Dr. ..." />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] text-muted-foreground mb-0.5 block">Capacité</label>
                <input type="number" value={editData.capacity || 0} onChange={e => setEditData(p => ({ ...p, capacity: Number(e.target.value) }))}
                  className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <div>
                <label className="text-[9px] text-muted-foreground mb-0.5 block">Lits dispo</label>
                <input type="number" value={editData.available_beds || 0} onChange={e => setEditData(p => ({ ...p, available_beds: Number(e.target.value) }))}
                  className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setEditData(p => ({ ...p, is_open: !p.is_open }))}
                className={cn("w-7 h-4 transition-colors relative", editData.is_open ? "bg-success" : "bg-muted")}>
                <div className={cn("w-3 h-3 bg-foreground absolute top-0.5 transition-all", editData.is_open ? "left-3.5" : "left-0.5")} />
              </button>
              <span className="text-[10px] text-foreground">{editData.is_open ? "Ouvert" : "Fermé"}</span>
            </div>
          </div>
        ) : (
          <>
            <div className="flex justify-between"><span className="text-muted-foreground">Adresse</span><span className="text-foreground text-right max-w-[55%]">{structure.address}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Téléphone</span><span className="text-foreground font-mono">{structure.phone}</span></div>
            {(structure as any).email && <div className="flex justify-between"><span className="text-muted-foreground">Email</span><span className="text-foreground text-right max-w-[55%]">{(structure as any).email}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">Horaires</span><span className="text-foreground">{structure.operating_hours}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Contact</span><span className="text-foreground">{structure.contact_person}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Statut</span><span className={structure.is_open ? "text-success font-medium" : "text-critical font-medium"}>{structure.is_open ? "Ouvert" : "Fermé"}</span></div>
            {structure.capacity != null && structure.capacity > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Capacité</span><span className="text-foreground">{structure.capacity}</span></div>}
            {structure.available_beds != null && <div className="flex justify-between"><span className="text-muted-foreground">Lits dispo</span><span className="text-foreground font-semibold">{structure.available_beds}</span></div>}
          </>
        )}
      </div>
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">GPS</div>
        {editing ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[9px] text-muted-foreground mb-0.5 block">Latitude</label>
              <input type="text" inputMode="decimal" value={editData.lat != null ? String(editData.lat) : ""} onChange={e => {
                const raw = e.target.value;
                if (raw.trim() === "" || raw.trim() === "-" || raw.trim() === "," || raw.trim() === ".") { setEditData(p => ({ ...p, lat: undefined as any })); return; }
                const parsed = parseCoord(raw);
                if (parsed !== undefined) setEditData(p => ({ ...p, lat: parsed }));
              }}
                placeholder="-4.312045"
                className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border font-mono focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div>
              <label className="text-[9px] text-muted-foreground mb-0.5 block">Longitude</label>
              <input type="text" inputMode="decimal" value={editData.lng != null ? String(editData.lng) : ""} onChange={e => {
                const raw = e.target.value;
                if (raw.trim() === "" || raw.trim() === "-" || raw.trim() === "," || raw.trim() === ".") { setEditData(p => ({ ...p, lng: undefined as any })); return; }
                const parsed = parseCoord(raw);
                if (parsed !== undefined) setEditData(p => ({ ...p, lng: parsed }));
              }}
                placeholder="15.318024"
                className="w-full px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border font-mono focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
          </div>
        ) : (
          <div className="text-[10px]"><CopyableCoordinates lat={structure.lat} lng={structure.lng} className="text-[10px]" /></div>
        )}
      </div>
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Spécialités</div>
        {editing ? (
          <div className="flex flex-wrap gap-0.5">
            {(Object.keys(urgencyCategoryLabels) as UrgencyCategory[]).map(spec => {
              const selected = ((editData.specialties || []) as string[]).includes(spec);
              return (
                <button key={spec} onClick={() => toggleEditSpecialty(spec)}
                  className={cn("text-[9px] px-1.5 py-0.5 border transition-colors flex items-center gap-0.5",
                    selected ? "bg-primary/10 text-primary border-primary/30" : "border-border text-muted-foreground"
                  )}>
                  {selected && <Check className="w-2 h-2" />}
                  {urgencyCategoryLabels[spec]}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap gap-0.5">
            {(structure.specialties || []).map(s => (
              <span key={s} className="text-[9px] px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20">{urgencyCategoryLabels[s]}</span>
            ))}
          </div>
        )}
      </div>
      <div className="p-3 border-b border-border">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Équipements</div>
        {editing ? (
          <>
            <div className="flex gap-1.5 mb-1.5">
              <input type="text" value={editEquipInput} onChange={e => setEditEquipInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addEditEquipment()} placeholder="Scanner, Bloc..."
                className="flex-1 px-2.5 py-1 text-[11px] bg-muted text-foreground border border-border focus:outline-none focus:ring-1 focus:ring-primary" />
              <button onClick={addEditEquipment} className="px-2 py-1 bg-accent text-foreground text-[10px] hover:bg-accent/80"><Plus className="w-3 h-3" /></button>
            </div>
            <div className="flex flex-wrap gap-0.5">
              {(editData.equipment || []).map((eq, i) => (
                <span key={i} className="text-[9px] px-1.5 py-0.5 bg-accent text-foreground border border-border flex items-center gap-0.5">
                  {eq}
                  <button onClick={() => setEditData(p => ({ ...p, equipment: (p.equipment || []).filter((_, j) => j !== i) }))} className="hover:text-critical"><X className="w-2 h-2" /></button>
                </span>
              ))}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-0.5">
            {(structure.equipment || []).map(eq => (
              <span key={eq} className="text-[9px] px-1.5 py-0.5 bg-accent text-foreground border border-border">{eq}</span>
            ))}
          </div>
        )}
      </div>


      <div className="p-3 flex-shrink-0">
        <button
          onClick={() => onViewOnRadar?.(structure)}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
          <MapPin className="w-3 h-3" /> Voir sur le Radar
        </button>
      </div>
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
