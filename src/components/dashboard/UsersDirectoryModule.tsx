/**
 * UsersDirectoryModule — Répertoire unifié de tous les utilisateurs
 * Vue globale avec filtres par rôle + formulaire de création
 */

import { useState, useEffect } from "react";
import { useUsersDirectory, useCreateUserDirectory, useUpdateUserDirectory, useStructures, type DBUserDirectory, type UserRole } from "@/hooks/useSupabaseData";
import { supabase } from "@/integrations/supabase/client";
import { generatePIN, generateUniqueAgentId } from "@/lib/credentials";
import { Search, Plus, X, User, Phone, PhoneOutgoing, ChevronRight, Ban, Users, MapPin, Battery, Navigation, Gauge, Crosshair, Copy, Check, Radar, Building2, Shield, Key, Eye, EyeOff } from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { toast } from "sonner";
import { CopyableCoordinates } from "./CopyableCoordinates";
import type { ActiveRescuer } from "@/hooks/useActiveRescuers";

const ALL_ROLES: { value: UserRole; label: string }[] = [
  { value: "citoyen", label: "Citoyen" },
  { value: "secouriste", label: "Secouriste" },
  { value: "call_center", label: "Call Center" },
  { value: "volontaire", label: "Volontaire" },
  { value: "superviseur", label: "Superviseur" },
  { value: "admin", label: "Admin" },
];

const CREATABLE_ROLES: { value: UserRole; label: string }[] = [
  { value: "citoyen", label: "Citoyen" },
  { value: "secouriste", label: "Secouriste" },
  { value: "call_center", label: "Call Center" },
  { value: "volontaire", label: "Volontaire" },
  { value: "superviseur", label: "Superviseur" },
  { value: "admin", label: "Admin" },
];

const roleLabels: Record<UserRole, string> = {
  citoyen: "Citoyen", secouriste: "Secouriste", call_center: "Call Center",
  hopital: "Hôpital", volontaire: "Volontaire", superviseur: "Superviseur", admin: "Admin",
};
const roleBg: Record<string, string> = {
  citoyen: "bg-muted text-muted-foreground",
  secouriste: "bg-pompier/10 text-pompier",
  call_center: "bg-primary/10 text-primary",
  hopital: "bg-medical/10 text-medical",
  volontaire: "bg-success/10 text-success",
  superviseur: "bg-warning/10 text-warning",
  admin: "bg-critical/10 text-critical",
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours}h`;
  return `il y a ${Math.floor(hours / 24)}j`;
}

interface UsersDirectoryModuleProps {
  onCallCitizen?: (phone: string, name: string, authUserId?: string) => void;
  onLocateOnRadar?: (lat: number, lng: number) => void;
}

export function UsersDirectoryModule({ onCallCitizen, onLocateOnRadar }: UsersDirectoryModuleProps) {
  const { data: allUsers = [] } = useUsersDirectory();
  const { data: structures = [] } = useStructures();
  const createMutation = useCreateUserDirectory();
  const updateMutation = useUpdateUserDirectory();
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState<string>("all");
  const [selected, setSelected] = useState<DBUserDirectory | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newUser, setNewUser] = useState<Partial<DBUserDirectory>>({ role: "citoyen" });
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [telemetry, setTelemetry] = useState<ActiveRescuer | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [fallbackPosition, setFallbackPosition] = useState<{ lat: number; lng: number; source: string } | null>(null);

  // Fetch telemetry when a user is selected, with fallback to call_history/incidents
  useEffect(() => {
    if (!selected) {
      setTelemetry(null);
      setFallbackPosition(null);
      return;
    }
    setTelemetryLoading(true);
    setFallbackPosition(null);

    const fetchPosition = async () => {
      // 1. Try active_rescuers
      if (selected.auth_user_id) {
        const { data } = await supabase
          .from("active_rescuers")
          .select("*")
          .eq("user_id", selected.auth_user_id)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) {
          setTelemetry(data as ActiveRescuer);
          setTelemetryLoading(false);
          return;
        }
      }
      setTelemetry(null);

      // 2. Fallback: call_history by phone
      if (selected.phone) {
        const norm = selected.phone.replace(/[\s()\-]/g, "");
        const { data: call } = await supabase
          .from("call_history")
          .select("caller_lat, caller_lng")
          .or(`caller_phone.ilike.%${norm}%,caller_phone.ilike.%${selected.phone}%`)
          .not("caller_lat", "is", null)
          .not("caller_lng", "is", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (call?.caller_lat && call?.caller_lng) {
          setFallbackPosition({ lat: call.caller_lat, lng: call.caller_lng, source: "Dernier appel" });
          setTelemetryLoading(false);
          return;
        }

        // 3. Fallback: incidents by phone
        const { data: incident } = await supabase
          .from("incidents")
          .select("location_lat, location_lng")
          .or(`caller_phone.ilike.%${norm}%,caller_phone.ilike.%${selected.phone}%`)
          .not("location_lat", "is", null)
          .not("location_lng", "is", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (incident?.location_lat && incident?.location_lng) {
          setFallbackPosition({ lat: incident.location_lat, lng: incident.location_lng, source: "Dernier incident" });
          setTelemetryLoading(false);
          return;
        }
      }
      setTelemetryLoading(false);
    };

    fetchPosition();
  }, [selected?.id, selected?.auth_user_id, selected?.phone]);

  const handleCopyForRadar = async () => {
    if (!telemetry) return;
    const coords = `${telemetry.lat.toFixed(5)}, ${telemetry.lng.toFixed(5)}`;
    try {
      await navigator.clipboard.writeText(coords);
      setCopiedCoords(true);
      toast.success("Coordonnées copiées pour le radar", { description: coords, duration: 2000 });
      setTimeout(() => setCopiedCoords(false), 2000);
    } catch {
      toast.error("Impossible de copier");
    }
  };

  const filtered = allUsers.filter(u => {
    const matchSearch = `${u.first_name} ${u.last_name}`.toLowerCase().includes(search.toLowerCase()) || (u.phone || "").includes(search) || (u.email || "").toLowerCase().includes(search.toLowerCase());
    const matchRole = filterRole === "all" || u.role === filterRole;
    const matchStatus = filterStatus === "all" || (filterStatus === "online" && u.status === "online") || (filterStatus === "offline" && u.status !== "online");
    return matchSearch && matchRole && matchStatus;
  });

  const roleCounts = allUsers.reduce((acc, u) => { acc[u.role] = (acc[u.role] || 0) + 1; return acc; }, {} as Record<string, number>);
  const onlineCount = allUsers.filter(u => u.status === "online").length;

  const handleCreate = async () => {
    if (!newUser.first_name || !newUser.last_name) return;
    const dashboardRoles: UserRole[] = ["call_center", "superviseur", "admin"];
    if (newUser.role && dashboardRoles.includes(newUser.role) && newUser.email) {
      try {
        const { invokeCreateUser } = await import("@/lib/createUserAccount");
        const roleMap: Record<string, string> = { call_center: "operator", superviseur: "supervisor", admin: "admin" };
        const result = await invokeCreateUser({
          email: newUser.email,
          full_name: `${newUser.first_name} ${newUser.last_name}`,
          role: roleMap[newUser.role] || "operator",
        });
        if (result?.user_id) {
          createMutation.mutate({ ...newUser, auth_user_id: result.user_id } as any);
          toast.success(`Compte créé. Identifiants envoyés à ${newUser.email}`);
        } else {
          toast.error(result?.error || "Erreur création");
          return;
        }
      } catch (err: any) {
        toast.error(err.message);
        return;
      }
    } else {
      createMutation.mutate(newUser as any);
      toast.success("Utilisateur ajouté");
    }
    setShowCreate(false);
    setNewUser({ role: "citoyen" });
  };

  return (
    <div className="h-full">
      <ResizablePanelGroup direction="horizontal">
        <ResizablePanel defaultSize={60} minSize={35}>
          <div className="h-full flex flex-col">
            <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs font-semibold text-foreground">Répertoire Utilisateurs</h2>
                  <InfoTip content="Vue globale de tous les utilisateurs du système, classés par rôle." side="bottom" />
                </div>
                <p className="text-[9px] text-muted-foreground mt-0.5">{allUsers.length} utilisateurs</p>
              </div>
              <button onClick={() => { setShowCreate(true); setSelected(null); }} className="flex items-center gap-1 px-2.5 py-1 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                <Plus className="w-3 h-3" /> Créer
              </button>
            </div>

            {/* Role filters */}
            <div className="px-3 py-1.5 border-b border-border flex items-center gap-1 flex-wrap flex-shrink-0">
              <button onClick={() => setFilterRole("all")} className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors", filterRole === "all" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>Tous ({allUsers.length})</button>
              {ALL_ROLES.map(r => (
                <button key={r.value} onClick={() => setFilterRole(r.value)}
                  className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors", filterRole === r.value ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>{r.label} ({roleCounts[r.value] || 0})</button>
              ))}
            </div>
            {/* Status filters */}
            <div className="px-3 py-1 border-b border-border flex items-center gap-1 flex-shrink-0">
              <span className="text-[8px] uppercase tracking-wider text-muted-foreground font-semibold mr-1">Statut:</span>
              <button onClick={() => setFilterStatus("all")} className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors", filterStatus === "all" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>Tous</button>
              <button onClick={() => setFilterStatus("online")} className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors flex items-center gap-1", filterStatus === "online" ? "bg-success/10 text-success" : "text-muted-foreground hover:text-foreground")}><div className="w-1.5 h-1.5 rounded-full bg-success" /> En ligne ({onlineCount})</button>
              <button onClick={() => setFilterStatus("offline")} className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors", filterStatus === "offline" ? "bg-muted text-muted-foreground" : "text-muted-foreground hover:text-foreground")}>Hors ligne ({allUsers.length - onlineCount})</button>
            </div>

            <div className="px-3 py-1.5 border-b border-border flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                <input type="text" placeholder="Rechercher par nom, téléphone ou email..." value={search} onChange={e => setSearch(e.target.value)}
                  className="w-full pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {filtered.map(u => {
                // For hopital users, find linked structure
                const linkedStructure = u.role === "hopital" ? structures.find(s => s.linked_user_id === u.id) : null;
                return (
                <button key={u.id}
                  onClick={() => { setSelected(u); setShowCreate(false); }}
                  className={cn("w-full flex items-center gap-2.5 px-3 py-2.5 border-b border-border/50 hover:bg-accent/30 transition-colors text-left", selected?.id === u.id && "bg-accent/50")}>
                  <div className={cn("w-7 h-7 flex items-center justify-center flex-shrink-0", roleBg[u.role] || "bg-accent")}>
                    {u.role === "hopital" ? <Building2 className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-medium text-foreground">{u.first_name} {u.last_name}</div>
                    {u.role === "hopital" && linkedStructure ? (
                      <div className="text-[9px] text-muted-foreground flex items-center gap-1">
                        <span>{linkedStructure.name}</span>
                        <span>·</span>
                        <span className={linkedStructure.is_open ? "text-success" : "text-critical"}>{linkedStructure.is_open ? "Ouvert" : "Fermé"}</span>
                      </div>
                    ) : (
                      <div className="text-[9px] text-muted-foreground">{u.phone || u.email || "—"}</div>
                    )}
                  </div>
                  {u.role !== "citoyen" && u.agent_login_id && (
                    <span className="text-[8px] px-1.5 py-0.5 font-mono bg-success/10 text-success flex-shrink-0">{u.agent_login_id}</span>
                  )}
                  {u.role !== "citoyen" && !u.agent_login_id && (
                    <span className="text-[8px] px-1.5 py-0.5 bg-warning/10 text-warning flex-shrink-0">Sans accès</span>
                  )}
                  <span className={cn("text-[8px] px-1.5 py-0.5 font-medium flex-shrink-0", roleBg[u.role])}>{roleLabels[u.role]}</span>
                  <ChevronRight className="w-2.5 h-2.5 text-muted-foreground flex-shrink-0" />
                </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="p-6 text-center text-[10px] text-muted-foreground">Aucun résultat</div>
              )}
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel defaultSize={40} minSize={20}>
          <div className="h-full bg-card flex flex-col">
            {showCreate ? (
              <div className="flex flex-col h-full overflow-y-auto">
                <div className="p-3 border-b border-border flex items-center justify-between">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Nouvel utilisateur</div>
                  <button onClick={() => setShowCreate(false)} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  <div>
                    <label className="text-[9px] text-muted-foreground mb-1 block">Rôle *</label>
                    <div className="grid grid-cols-2 gap-1">
                      {CREATABLE_ROLES.map(r => (
                        <button key={r.value} onClick={() => setNewUser(p => ({ ...p, role: r.value }))}
                          className={cn("px-2 py-1 text-[9px] font-medium border transition-colors", newUser.role === r.value ? "bg-primary/10 text-primary border-primary/30" : "border-border text-muted-foreground")}>{r.label}</button>
                      ))}
                    </div>
                  </div>
                  <InputField label="Prénom *" value={newUser.first_name || ""} onChange={v => setNewUser(p => ({ ...p, first_name: v }))} placeholder="Jean-Pierre" />
                  <InputField label="Nom *" value={newUser.last_name || ""} onChange={v => setNewUser(p => ({ ...p, last_name: v }))} placeholder="Kabongo" />
                  <InputField label="Téléphone" value={newUser.phone || ""} onChange={v => setNewUser(p => ({ ...p, phone: v }))} placeholder="+243 81 100 11 01" />
                  <InputField label="Email" value={newUser.email || ""} onChange={v => setNewUser(p => ({ ...p, email: v }))} placeholder="user@example.com" />
                  {newUser.role && ["secouriste", "call_center", "superviseur", "admin"].includes(newUser.role) && (
                    <>
                      <InputField label="Grade" value={newUser.grade || ""} onChange={v => setNewUser(p => ({ ...p, grade: v }))} placeholder="Lieutenant" />
                      <InputField label="Matricule" value={newUser.matricule || ""} onChange={v => setNewUser(p => ({ ...p, matricule: v }))} placeholder="USR-2024-0001" />
                      <InputField label="Spécialisation" value={newUser.specialization || ""} onChange={v => setNewUser(p => ({ ...p, specialization: v }))} placeholder="Intervention" />
                    </>
                  )}
                  {newUser.role === "citoyen" && (
                    <>
                      <InputField label="Adresse" value={newUser.address || ""} onChange={v => setNewUser(p => ({ ...p, address: v }))} placeholder="Avenue du Fleuve 12" />
                      <InputField label="N° Identité" value={newUser.id_number || ""} onChange={v => setNewUser(p => ({ ...p, id_number: v }))} placeholder="ID-000000" />
                    </>
                  )}
                </div>
                <div className="p-3 border-t border-border">
                  <button onClick={handleCreate}
                    disabled={!newUser.first_name || !newUser.last_name}
                    className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold transition-colors", newUser.first_name && newUser.last_name ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-muted text-muted-foreground cursor-not-allowed")}><Plus className="w-3 h-3" /> Créer</button>
                </div>
              </div>
            ) : selected ? (
              <div className="p-3 space-y-3 overflow-y-auto">
                <div className="text-center pb-2 border-b border-border">
                  <div className={cn("w-12 h-12 mx-auto mb-1.5 flex items-center justify-center", roleBg[selected.role] || "bg-accent")}>
                    {selected.photo_url ? <img src={selected.photo_url} className="w-full h-full object-cover" /> : <User className="w-5 h-5" />}
                  </div>
                  <div className="text-xs font-semibold text-foreground">{selected.first_name} {selected.last_name}</div>
                  <span className={cn("text-[9px] px-2 py-0.5 font-medium mt-1 inline-block", roleBg[selected.role])}>{roleLabels[selected.role]}</span>
                </div>

                <div>
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Informations</div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between"><span className="text-muted-foreground">Tél</span><span className="text-foreground font-mono">{selected.phone || "—"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Email</span><span className="text-foreground">{selected.email || "—"}</span></div>
                    {selected.agent_login_id && <div className="flex justify-between"><span className="text-muted-foreground">ID Accès</span><span className="text-foreground font-mono font-bold">{selected.agent_login_id}</span></div>}
                    {selected.role !== "citoyen" && selected.credentials_sent && (
                      <div className="flex items-center gap-1.5 mt-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-success" />
                        <span className="text-[9px] text-success font-medium">Accès application actif</span>
                      </div>
                    )}
                    {selected.grade && <div className="flex justify-between"><span className="text-muted-foreground">Grade</span><span className="text-foreground">{selected.grade}</span></div>}
                    {selected.matricule && <div className="flex justify-between"><span className="text-muted-foreground">Matricule</span><span className="text-foreground font-mono">{selected.matricule}</span></div>}
                    {selected.specialization && <div className="flex justify-between"><span className="text-muted-foreground">Spécialisation</span><span className="text-foreground">{selected.specialization}</span></div>}
                    {selected.address && <div className="flex justify-between"><span className="text-muted-foreground">Adresse</span><span className="text-foreground">{selected.address}</span></div>}
                    {(selected as any).zone && <div className="flex justify-between"><span className="text-muted-foreground">Zone</span><span className="text-foreground">{(selected as any).zone}</span></div>}
                    {selected.call_count != null && selected.call_count > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Appels</span><span className="text-foreground">{selected.call_count}</span></div>}
                  </div>
                </div>

                {/* Telemetry / Last known position */}
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> Dernière position
                  </div>
                  {telemetryLoading ? (
                    <div className="text-[9px] text-muted-foreground animate-pulse">Chargement...</div>
                  ) : telemetry ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <CopyableCoordinates lat={telemetry.lat} lng={telemetry.lng} precision={5} className="text-[10px]" />
                        <span className="text-[8px] text-muted-foreground">{timeAgo(telemetry.updated_at)}</span>
                      </div>

                      {/* Telemetry grid */}
                      <div className="grid grid-cols-2 gap-1.5">
                        {telemetry.battery != null && (
                          <div className="flex items-center gap-1.5 px-2 py-1 bg-accent/50 rounded">
                            <Battery className={cn("w-3 h-3", telemetry.battery > 50 ? "text-success" : telemetry.battery > 20 ? "text-warning" : "text-critical")} />
                            <span className="text-[9px] text-foreground font-mono">{telemetry.battery}%</span>
                          </div>
                        )}
                        {telemetry.speed != null && (
                          <div className="flex items-center gap-1.5 px-2 py-1 bg-accent/50 rounded">
                            <Gauge className="w-3 h-3 text-primary" />
                            <span className="text-[9px] text-foreground font-mono">{(telemetry.speed * 3.6).toFixed(0)} km/h</span>
                          </div>
                        )}
                        {telemetry.heading != null && (
                          <div className="flex items-center gap-1.5 px-2 py-1 bg-accent/50 rounded">
                            <Navigation className="w-3 h-3 text-primary" style={{ transform: `rotate(${telemetry.heading}deg)` }} />
                            <span className="text-[9px] text-foreground font-mono">{telemetry.heading}°</span>
                          </div>
                        )}
                        {telemetry.accuracy != null && (
                          <div className="flex items-center gap-1.5 px-2 py-1 bg-accent/50 rounded">
                            <Crosshair className="w-3 h-3 text-muted-foreground" />
                            <span className="text-[9px] text-foreground font-mono">±{telemetry.accuracy.toFixed(0)}m</span>
                          </div>
                        )}
                      </div>

                      {/* Copy for radar button */}
                      <button
                        onClick={handleCopyForRadar}
                        className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 bg-primary/10 text-primary text-[9px] font-semibold hover:bg-primary/20 transition-colors rounded"
                      >
                        {copiedCoords ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedCoords ? "Copié !" : "Copier pour le radar"}
                      </button>
                    </div>
                  ) : fallbackPosition ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <CopyableCoordinates lat={fallbackPosition.lat} lng={fallbackPosition.lng} precision={5} className="text-[10px]" />
                        <span className="text-[8px] text-muted-foreground italic">{fallbackPosition.source}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[9px] text-muted-foreground/60 italic">Aucune position connue</div>
                  )}

                  {/* Localiser sur le radar */}
                  {onLocateOnRadar && (telemetry || fallbackPosition) && (
                    <button
                      onClick={() => {
                        const lat = telemetry ? telemetry.lat : fallbackPosition!.lat;
                        const lng = telemetry ? telemetry.lng : fallbackPosition!.lng;
                        onLocateOnRadar(lat, lng);
                      }}
                      className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 bg-pompier/10 text-pompier text-[9px] font-semibold hover:bg-pompier/20 transition-colors rounded mt-1"
                    >
                      <Radar className="w-3 h-3" /> Localiser sur le radar
                    </button>
                  )}
                </div>

                {selected.notes && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Notes</div>
                    <p className="text-[9px] text-muted-foreground">{selected.notes}</p>
                  </div>
                )}

                {/* Credential management for non-citizen, non-hopital users */}
                {selected.role !== "citoyen" && selected.role !== "hopital" && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Accès Application</div>
                    {selected.agent_login_id ? (
                      <div className="space-y-1.5 p-2 bg-muted/50 border border-border">
                        <div className="flex items-center gap-1.5">
                          <div className="w-1.5 h-1.5 rounded-full bg-success" />
                          <span className="text-[10px] text-success font-medium">Accès actif</span>
                        </div>
                        <div className="text-[10px]"><span className="text-muted-foreground">ID :</span> <span className="font-mono font-bold text-foreground">{selected.agent_login_id}</span></div>
                        <button
                          onClick={async () => {
                            try {
                              const newPin = generatePIN();
                              await supabase.from("users_directory").update({ pin_code: newPin } as any).eq("id", selected.id);
                              toast.success(`Nouveau code généré : ${newPin}`, { description: "Communiquez ce code à l'utilisateur.", duration: 10000 });
                            } catch (err: any) { toast.error(err.message); }
                          }}
                          className="w-full flex items-center justify-center gap-1 px-2 py-1 text-[9px] font-semibold bg-warning/10 text-warning hover:bg-warning/20 transition-colors">
                          <Shield className="w-3 h-3" /> Réinitialiser le code
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={async () => {
                          try {
                            const agentId = await generateUniqueAgentId();
                            const pin = generatePIN();
                            await supabase.from("users_directory").update({ agent_login_id: agentId, pin_code: pin, credentials_sent: true } as any).eq("id", selected.id);
                            toast.success(`Accès générés — ID: ${agentId} / Code: ${pin}`, { description: "Communiquez ces identifiants à l'utilisateur.", duration: 10000 });
                          } catch (err: any) { toast.error(err.message); }
                        }}
                        className="w-full flex items-center justify-center gap-1 py-1.5 bg-primary/10 text-primary text-[10px] font-medium hover:bg-primary/20 transition-colors">
                        <Key className="w-3 h-3" /> Générer les accès
                      </button>
                    )}
                  </div>
                )}

                {/* Hopital users — redirect to Structures */}
                {selected.role === "hopital" && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Accès Application</div>
                    <div className="p-2 bg-muted/30 border border-border text-center space-y-1">
                      <div className="text-[9px] text-muted-foreground">Les accès hôpitaux sont gérés depuis le module <span className="font-semibold text-primary">Structures</span></div>
                      {(() => {
                        const linkedStructure = structures.find(s => s.linked_user_id === selected.id);
                        return linkedStructure ? (
                          <div className="text-[9px] text-foreground font-medium">Structure liée : {linkedStructure.name}</div>
                        ) : null;
                      })()}
                    </div>
                  </div>
                )}

                {onCallCitizen && selected.phone && (
                  <button onClick={() => onCallCitizen(selected.phone!, `${selected.first_name} ${selected.last_name}`, selected.auth_user_id || undefined)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-success text-foreground text-[10px] font-semibold hover:bg-success/90 transition-colors">
                    <PhoneOutgoing className="w-3.5 h-3.5" /> Appeler
                  </button>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div>
                  <Users className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
                  <p className="text-[10px] text-muted-foreground">Sélectionnez un utilisateur</p>
                </div>
              </div>
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function InputField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div>
      <label className="text-[9px] text-muted-foreground mb-0.5 block">{label}</label>
      <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        className="w-full px-2 py-1 text-[11px] bg-transparent border-b border-border text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-primary/60 transition-colors" />
    </div>
  );
}
