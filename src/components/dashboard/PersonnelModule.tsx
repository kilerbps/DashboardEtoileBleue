/**
 * PersonnelModule — Gestion du personnel opérationnel (unifié via users_directory)
 * Filtre par rôles : secouriste, call_center, volontaire, superviseur
 */

import { useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useUsersDirectory, useCreateUserDirectory, useUpdateUserDirectory, useDeleteUserDirectory, useUnits, type DBUserDirectory, type UserRole } from "@/hooks/useSupabaseData";
import { supabase } from "@/integrations/supabase/client";
import {
  Search, Plus, X, User, Phone, Shield, Calendar, ChevronRight,
  Camera, Key, Send, Copy, Check, Eye, EyeOff, Edit2, Save, Trash2,
  Mail, AlertCircle,
} from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { generatePIN, generateUniqueAgentId } from "@/lib/credentials";
import { invokeCreateUser, waitForUserDirectoryEntry } from "@/lib/createUserAccount";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { toast } from "sonner";

/** Validate a phone number for DRC — must be +243, 0xx, or 243xx */
function isValidDRCPhone(phone: string): boolean {
  const n = phone.trim().replace(/\s+/g, "");
  if (n.startsWith("+243") || n.startsWith("243") || n.startsWith("0")) return true;
  return false;
}

const PERSONNEL_ROLES: { value: UserRole; label: string }[] = [
  { value: "secouriste", label: "Secouriste" },
  { value: "call_center", label: "Call Center" },
  { value: "volontaire", label: "Volontaire" },
  { value: "superviseur", label: "Superviseur" },
];

const typeLabels: Record<string, string> = { police: "Police", pompier: "Pompier", medical: "Médical" };
const typeColors: Record<string, string> = { police: "text-police", pompier: "text-pompier", medical: "text-medical" };
const typeBg: Record<string, string> = { police: "bg-police/10", pompier: "bg-pompier/10", medical: "bg-medical/10" };

const roleLabels: Record<UserRole, string> = {
  citoyen: "Citoyen", secouriste: "Secouriste", call_center: "Call Center",
  hopital: "Hôpital", volontaire: "Volontaire", superviseur: "Superviseur", admin: "Admin",
};
const roleBg: Record<string, string> = {
  secouriste: "bg-pompier/10 text-pompier", call_center: "bg-primary/10 text-primary",
  volontaire: "bg-success/10 text-success", superviseur: "bg-warning/10 text-warning",
};

interface Credentials { pin: string; agentId: string; generatedAt: Date; sentViaSMS: boolean; }

export function PersonnelModule() {
  const { operator } = useAuth();
  const canManage = operator?.role === "admin" || operator?.role === "superviseur" || operator?.role === "operateur";

  const personnelRoles: UserRole[] = ["secouriste", "call_center", "volontaire", "superviseur"];
  const { data: personnel = [] } = useUsersDirectory(personnelRoles);
  const { data: dbUnits = [] } = useUnits();
  const createMutation = useCreateUserDirectory();
  const updateMutation = useUpdateUserDirectory();
  const deleteMutation = useDeleteUserDirectory();

  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [selected, setSelected] = useState<DBUserDirectory | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newUser, setNewUser] = useState<Partial<DBUserDirectory>>({ role: "secouriste", type: "police", available: true });
  const [credentials, setCredentials] = useState<Record<string, Credentials>>({});
  const [showPin, setShowPin] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);



  const filtered = personnel.filter(p => {
    const matchSearch = `${p.first_name} ${p.last_name}`.toLowerCase().includes(search.toLowerCase()) || (p.matricule || "").toLowerCase().includes(search.toLowerCase());
    const matchRole = filterRole === "all" || p.role === filterRole;
    const matchType = filterType === "all" || p.type === filterType;
    return matchSearch && matchRole && matchType;
  });

  const handleCreate = async () => {
    if (!newUser.first_name || !newUser.last_name || !newUser.phone) return;

    // Validate phone prefix
    if (!isValidDRCPhone(newUser.phone)) {
      toast.error("Numéro invalide. Le préfixe doit être +243 pour la RDC.");
      return;
    }
    let photoUrl: string | undefined;
    if (photoFile) {
      const filePath = `agents/${Date.now()}_${photoFile.name}`;
      const { error: uploadError } = await supabase.storage.from("avatars").upload(filePath, photoFile);
      if (!uploadError) {
        const { data: urlData } = supabase.storage.from("avatars").getPublicUrl(filePath);
        photoUrl = urlData.publicUrl;
      }
    }

    // Generate 6-digit access credentials for ALL roles
    let agentLoginId: string | undefined;
    let pinCode: string | undefined;
    try {
      agentLoginId = await generateUniqueAgentId();
      pinCode = generatePIN();
    } catch (err: any) {
      toast.error(err.message);
      return;
    }

    const fullName = `${newUser.first_name} ${newUser.last_name}`.trim();
    const authEmail = newUser.email?.trim() || `agent-${agentLoginId}@etoilebleue.internal`;

    try {
      const createData = await invokeCreateUser({
        email: authEmail,
        full_name: fullName,
        role: newUser.role,
      });

      if (!createData.user_id) {
        toast.error("Erreur création compte : aucun user_id retourné");
        return;
      }

      const existingUser = await waitForUserDirectoryEntry(createData.user_id);
      const { error: updateError } = await supabase.from("users_directory").update({
        agent_login_id: agentLoginId,
        pin_code: pinCode,
        credentials_sent: true,
        phone: newUser.phone,
        grade: newUser.grade,
        matricule: newUser.matricule || `USR-${new Date().getFullYear()}-${String(personnel.length + 1).padStart(4, "0")}`,
        specialization: newUser.specialization,
        type: newUser.type,
        photo_url: photoUrl || null,
        available: newUser.available ?? true,
      } as any).eq("id", existingUser.id);

      if (updateError) {
        throw updateError;
      }

      setCredentials(prev => ({
        ...prev,
        [existingUser.id]: {
          pin: pinCode!,
          agentId: agentLoginId!,
          generatedAt: new Date(),
          sentViaSMS: false,
        },
      }));

      toast.success(`Personnel créé avec accès application. ID: ${agentLoginId}`);

      supabase.functions.invoke("send-credentials", {
        body: {
          full_name: fullName,
          phone: newUser.phone,
          email: newUser.email || undefined,
          agent_login_id: agentLoginId,
          pin_code: pinCode,
          role: newUser.role,
        },
      }).then(r => {
        if (r.data?.sms_error) toast.error(`SMS non envoyé : ${r.data.sms_error}`);
        else if (r.data?.sms_sent) toast.success("SMS d'accès envoyé ✓");
        if (r.data?.email_error) toast.error(`Email non envoyé : ${r.data.email_error}`);
        else if (r.data?.email_sent) toast.success("Email d'accès envoyé ✓");
      });
    } catch (err: any) {
      console.error("create-user exception:", err);
      toast.error(err.message || "Erreur lors de la création du compte");
      return;
    }

    setShowCreateForm(false);
    setNewUser({ role: "secouriste", type: "police", available: true });
    setPhotoPreview(null);
    setPhotoFile(null);
  };

  const handleGenerateAccess = useCallback(async (id: string) => {
    try {
      const agentId = await generateUniqueAgentId();
      const pin = generatePIN();

      // Check if user already has an auth account
      const person = personnel.find(p => p.id === id);
      if (person && !person.auth_user_id) {
        // Create auth account for existing user without one
        const techEmail = `agent-${agentId}@etoilebleue.internal`;
        const createData = await invokeCreateUser({
          email: techEmail,
          full_name: `${person.first_name} ${person.last_name}`.trim(),
          role: person.role,
        });

        if (!createData.user_id) {
          toast.error("Erreur création compte auth");
          return;
        }

        const duplicate = await waitForUserDirectoryEntry(createData.user_id);

        const { error: relinkError } = await supabase.from("users_directory").update({
          auth_user_id: createData.user_id,
          agent_login_id: agentId,
          pin_code: pin,
          credentials_sent: true,
        } as any).eq("id", id);

        if (relinkError) {
          throw relinkError;
        }

        if (duplicate.id !== id) {
          const { error: deleteError } = await supabase.from("users_directory").delete().eq("id", duplicate.id);
          if (deleteError) {
            throw deleteError;
          }
        }
      } else {
        updateMutation.mutate({ id, pin_code: pin, agent_login_id: agentId, credentials_sent: true } as any);
      }

      const creds: Credentials = { pin, agentId, generatedAt: new Date(), sentViaSMS: false };
      setCredentials(prev => ({ ...prev, [id]: creds }));
      toast.success(`Accès générés. ID: ${agentId}`);
    } catch (err: any) {
      toast.error(err.message);
    }
  }, [updateMutation, personnel]);

  const handleSendSMS = useCallback(async (id: string) => {
    const person = personnel.find(p => p.id === id);
    const creds = credentials[id];
    if (!person) return;

    const agentId = creds?.agentId || person.agent_login_id;
    const pin = creds?.pin || person.pin_code;
    if (!agentId || !pin) {
      toast.error("Aucun identifiant généré. Générez d'abord les accès.");
      return;
    }
    if (!person.phone) {
      toast.error("Aucun numéro de téléphone renseigné.");
      return;
    }

    // Validate phone prefix
    if (!isValidDRCPhone(person.phone)) {
      toast.error("Numéro invalide. Le préfixe doit être +243 pour la RDC.");
      return;
    }

    toast.loading("Envoi des accès en cours...", { id: "send-creds" });
    try {
      const res = await supabase.functions.invoke("send-credentials", {
        body: {
          full_name: `${person.first_name} ${person.last_name}`.trim(),
          phone: person.phone,
          email: person.email || undefined,
          agent_login_id: agentId,
          pin_code: pin,
          role: person.role,
        },
      });

      if (res.error) throw new Error(res.error.message);

      const { sms_sent, email_sent } = res.data || {};
      setCredentials(prev => ({ ...prev, [id]: { ...prev[id], sentViaSMS: sms_sent } }));
      updateMutation.mutate({ id, credentials_sent: true } as any);

      const parts: string[] = [];
      if (sms_sent) parts.push("SMS envoyé ✓");
      if (email_sent) parts.push("Email envoyé ✓");
      if (parts.length === 0) parts.push("Aucun canal d'envoi disponible");

      toast.success(parts.join(" • "), { id: "send-creds" });
    } catch (err: any) {
      toast.error(`Erreur envoi: ${err.message}`, { id: "send-creds" });
    }
  }, [updateMutation, personnel, credentials]);

  const handleCopy = useCallback((text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  }, []);

  const handlePhotoSelect = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (file) { setPhotoFile(file); setPhotoPreview(URL.createObjectURL(file)); }
    };
    input.click();
  };

  const handleDelete = useCallback((id: string) => {
    deleteMutation.mutate(id);
    setSelected(null);
  }, [deleteMutation]);

  const handleUpdate = useCallback((updates: Partial<DBUserDirectory>) => {
    if (!selected) return;
    updateMutation.mutate({ id: selected.id, ...updates } as any);
    setSelected(prev => prev ? { ...prev, ...updates } : null);
    setEditing(false);
  }, [selected, updateMutation]);

  const assignedUnit = selected?.assigned_unit_id ? dbUnits.find(u => u.id === selected.assigned_unit_id) : null;
  const userCreds = selected ? credentials[selected.id] : null;

  if (!canManage) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-[10px] text-muted-foreground/50">
          Accès réservé aux administrateurs, superviseurs et opérateurs.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full">
      <ResizablePanelGroup direction="horizontal">
        <ResizablePanel defaultSize={65} minSize={40}>
          <div className="h-full flex flex-col min-w-0">
            <div className="p-3 border-b border-border flex items-center justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs font-semibold text-foreground">Personnel</h2>
                  <InfoTip content="Registre unifié du personnel opérationnel : secouristes, opérateurs, volontaires et superviseurs." side="bottom" />
                </div>
                <p className="text-[9px] text-muted-foreground mt-0.5">
                  {personnel.length} membres · {personnel.filter(p => p.available).length} disponibles
                </p>
              </div>
              <button onClick={() => { setShowCreateForm(true); setSelected(null); setEditing(false); }}
                className="flex items-center gap-1 px-2.5 py-1 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                <Plus className="w-3 h-3" /> Nouveau
              </button>
            </div>

            {/* Filters */}
            <div className="px-3 py-1.5 border-b border-border flex items-center gap-1.5 flex-wrap">
              <button onClick={() => setFilterRole("all")} className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors uppercase tracking-wider", filterRole === "all" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent")}>Tous</button>
              {PERSONNEL_ROLES.map(r => (
                <button key={r.value} onClick={() => setFilterRole(r.value)}
                  className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors uppercase tracking-wider", filterRole === r.value ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent")}>{r.label}</button>
              ))}
            </div>

            {filterRole === "secouriste" && (
              <div className="px-3 py-1 border-b border-border flex items-center gap-1.5">
                {["all", "police", "pompier", "medical"].map(t => (
                  <button key={t} onClick={() => setFilterType(t)}
                    className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors", filterType === t ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")}>{t === "all" ? "Tous corps" : typeLabels[t]}</button>
                ))}
              </div>
            )}

            <div className="px-3 py-1.5 border-b border-border">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                <input type="text" placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
                  className="w-full pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Nom</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Rôle</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Grade</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Matricule</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(p => (
                    <tr key={p.id}
                      onClick={() => { setSelected(p); setShowCreateForm(false); setEditing(false); }}
                      className={cn("border-b border-border/50 transition-colors cursor-pointer", selected?.id === p.id ? "bg-accent/50" : "hover:bg-accent/30")}>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <div className={cn("w-5 h-5 flex items-center justify-center text-[8px] font-medium", p.type ? typeBg[p.type] || "bg-accent" : "bg-accent", p.type ? typeColors[p.type] || "text-foreground" : "text-foreground")}>
                            {p.first_name[0]}{p.last_name[0]}
                          </div>
                          <span className="font-medium text-foreground">{p.grade ? `${p.grade} ` : ""}{p.last_name} {p.first_name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2"><span className={cn("text-[9px] px-1.5 py-0.5 font-medium", roleBg[p.role] || "bg-accent text-foreground")}>{roleLabels[p.role]}</span></td>
                      <td className="px-3 py-2 text-foreground">{p.grade || "—"}</td>
                      <td className="px-3 py-2 font-mono text-muted-foreground">{p.matricule || "—"}</td>
                      <td className="px-3 py-2"><span className={cn("text-[9px] font-medium", p.available ? "text-success" : "text-warning")}>{p.available ? "Disponible" : "Affecté"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel defaultSize={35} minSize={20}>
          <div className="h-full bg-card flex flex-col overflow-hidden">
            {showCreateForm ? (
              <div className="flex flex-col h-full overflow-y-auto">
                <div className="p-3 border-b border-border flex items-center justify-between">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Nouveau personnel</div>
                  <button onClick={() => setShowCreateForm(false)} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {/* Photo */}
                  <div className="flex items-center gap-3 pb-2 border-b border-border">
                    <button onClick={handlePhotoSelect} className={cn("w-14 h-14 flex items-center justify-center border border-dashed border-border hover:border-primary transition-colors", !photoPreview && "bg-muted")}>
                      {photoPreview ? <img src={photoPreview} className="w-full h-full object-cover" /> : <div className="text-center"><Camera className="w-4 h-4 text-muted-foreground mx-auto" /><span className="text-[8px] text-muted-foreground">Photo</span></div>}
                    </button>
                  </div>

                  {/* Role */}
                  <div>
                    <label className="text-[9px] text-muted-foreground mb-1 block">Rôle *</label>
                    <div className="grid grid-cols-2 gap-1">
                      {PERSONNEL_ROLES.map(r => (
                        <button key={r.value} onClick={() => setNewUser(p => ({ ...p, role: r.value }))}
                          className={cn("px-2 py-1 text-[9px] font-medium border transition-colors", newUser.role === r.value ? "bg-primary/10 text-primary border-primary/30" : "border-border text-muted-foreground")}>{r.label}</button>
                      ))}
                    </div>
                  </div>

                  {/* Type (only for secouriste) */}
                  {newUser.role === "secouriste" && (
                    <div>
                      <label className="text-[9px] text-muted-foreground mb-1 block">Corps *</label>
                      <div className="grid grid-cols-3 gap-1">
                        {(["police", "pompier", "medical"] as const).map(type => (
                          <button key={type} onClick={() => setNewUser(p => ({ ...p, type }))}
                            className={cn("px-2 py-1 text-[9px] font-medium border transition-colors", newUser.type === type ? `${typeBg[type]} ${typeColors[type]} border-current` : "border-border text-muted-foreground")}>{typeLabels[type]}</button>
                        ))}
                      </div>
                    </div>
                  )}

                  <InputField label="Prénom *" value={newUser.first_name || ""} onChange={v => setNewUser(p => ({ ...p, first_name: v }))} placeholder="Kabongo" />
                  <InputField label="Nom *" value={newUser.last_name || ""} onChange={v => setNewUser(p => ({ ...p, last_name: v }))} placeholder="Mwamba" />
                  <InputField label="Grade" value={newUser.grade || ""} onChange={v => setNewUser(p => ({ ...p, grade: v }))} placeholder="Lieutenant" />
                  <InputField label="Téléphone *" value={newUser.phone || ""} onChange={v => setNewUser(p => ({ ...p, phone: v }))} placeholder="+243 81 100 11 01" />
                  <InputField label="Email" value={newUser.email || ""} onChange={v => setNewUser(p => ({ ...p, email: v }))} placeholder="agent@etoilebleue.cd" />
                  <InputField label="Matricule" value={newUser.matricule || ""} onChange={v => setNewUser(p => ({ ...p, matricule: v }))} placeholder="PNC-2024-0001" />
                  <InputField label="Spécialisation" value={newUser.specialization || ""} onChange={v => setNewUser(p => ({ ...p, specialization: v }))} placeholder="Intervention tactique" />
                </div>
                <div className="p-3 border-t border-border">
                  <button onClick={handleCreate}
                    disabled={!newUser.first_name || !newUser.last_name || !newUser.phone}
                    className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold transition-colors", newUser.first_name && newUser.last_name && newUser.phone ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-muted text-muted-foreground cursor-not-allowed")}><Plus className="w-3 h-3" /> Enregistrer</button>
                </div>
              </div>
            ) : selected ? (
              <div className="flex flex-col h-full overflow-y-auto">
                <div className="p-3 border-b border-border">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Fiche Personnel</div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setEditing(!editing)} className="p-1 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"><Edit2 className="w-3 h-3" /></button>
                      <button onClick={() => handleDelete(selected.id)} className="p-1 hover:bg-critical/10 text-muted-foreground hover:text-critical transition-colors"><Trash2 className="w-3 h-3" /></button>
                      <button onClick={() => setSelected(null)} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className={cn("w-10 h-10 flex items-center justify-center text-sm font-medium", selected.type ? typeBg[selected.type] || "bg-accent" : "bg-accent", selected.type ? typeColors[selected.type] || "text-foreground" : "text-foreground")}>
                      {selected.photo_url ? <img src={selected.photo_url} className="w-full h-full object-cover" /> : `${selected.first_name[0]}${selected.last_name[0]}`}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-foreground">{selected.grade ? `${selected.grade} ` : ""}{selected.first_name} {selected.last_name}</div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className={cn("text-[9px] px-1.5 py-0.5 font-medium", roleBg[selected.role] || "bg-accent text-foreground")}>{roleLabels[selected.role]}</span>
                        {selected.type && <span className={cn("text-[9px] px-1.5 py-0.5 font-medium", typeBg[selected.type], typeColors[selected.type])}>{typeLabels[selected.type]}</span>}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-3">
                  {/* Info */}
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Informations</div>
                    <div className="space-y-1 text-xs">
                      <InfoRow label="Matricule" value={selected.matricule || "—"} />
                      <InfoRow label="Téléphone" value={selected.phone || "—"} />
                      <InfoRow label="Email" value={selected.email || "—"} />
                      <InfoRow label="Spécialisation" value={selected.specialization || "—"} />
                      {assignedUnit && <InfoRow label="Unité" value={assignedUnit.callsign} />}
                    </div>
                  </div>

                  {/* Credentials section for ALL non-citizen roles */}
                  {selected.role !== "citoyen" && (
                    <div>
                      <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Accès Application</div>
                      {userCreds || selected.pin_code ? (
                        <div className="space-y-2 p-2 bg-muted/50 border border-border">
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="text-[9px] text-muted-foreground">PIN</div>
                              <div className="text-xs font-mono text-foreground flex items-center gap-1">
                                {showPin ? (userCreds?.pin || selected.pin_code) : "••••••"}
                                <button onClick={() => setShowPin(!showPin)} className="text-muted-foreground hover:text-foreground"><Eye className="w-3 h-3" /></button>
                                <button onClick={() => handleCopy(userCreds?.pin || selected.pin_code || "", "pin")} className="text-muted-foreground hover:text-foreground">{copiedField === "pin" ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}</button>
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] text-muted-foreground">ID Agent</div>
                              <div className="text-xs font-mono text-foreground flex items-center gap-1">
                                {userCreds?.agentId || selected.agent_login_id || "—"}
                                <button onClick={() => handleCopy(userCreds?.agentId || selected.agent_login_id || "", "id")} className="text-muted-foreground hover:text-foreground">{copiedField === "id" ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}</button>
                              </div>
                            </div>
                          </div>
                          {userCreds && !userCreds.sentViaSMS && (
                            <button onClick={() => handleSendSMS(selected.id)} className="w-full flex items-center justify-center gap-1 py-1 bg-success/10 text-success text-[9px] font-medium hover:bg-success/20 transition-colors"><Send className="w-3 h-3" /> Envoyer par SMS</button>
                          )}
                          {(userCreds?.sentViaSMS || selected.credentials_sent) && <div className="text-[9px] text-success flex items-center gap-1"><Check className="w-3 h-3" /> Accès envoyés</div>}
                        </div>
                      ) : (
                        <button onClick={() => handleGenerateAccess(selected.id)} className="w-full flex items-center justify-center gap-1 py-1.5 bg-primary/10 text-primary text-[10px] font-medium hover:bg-primary/20 transition-colors"><Key className="w-3 h-3" /> Générer les accès</button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div>
                  <User className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
                  <p className="text-[10px] text-muted-foreground">Sélectionnez un membre du personnel</p>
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

function InfoRow({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between"><span className="text-muted-foreground">{label}</span><span className="text-foreground">{value}</span></div>;
}
