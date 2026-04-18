/**
 * ============================================================================
 * UserProfilePanel — Panneau profil opérateur
 * ============================================================================
 *
 * Affiché en overlay depuis la sidebar. Permet :
 * - Voir le profil détaillé de l'opérateur connecté
 * - Modifier les informations de profil
 * - Changer le mot de passe
 *
 * CONNEXION BACKEND :
 * - Profil : GET /api/auth/me
 * - Mise à jour : PATCH /api/auth/profile
 * - Mot de passe : POST /api/auth/change-password
 * ============================================================================
 */

import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { X, User, Lock, Save, Check, AlertTriangle, Edit2, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

const SPECIALTY_OPTIONS = [
  { value: "medical", label: "Médical" },
  { value: "trauma", label: "Trauma" },
  { value: "fire", label: "Incendie" },
  { value: "security", label: "Sécurité" },
  { value: "rescue", label: "Sauvetage" },
  { value: "pediatric", label: "Pédiatrie" },
  { value: "cardiac", label: "Cardiaque" },
  { value: "psych", label: "Psy/Crisis" },
];

const SPECIALTY_COLORS: Record<string, string> = {
  medical: "bg-primary/10 text-primary border-primary/20",
  trauma: "bg-critical/10 text-critical border-critical/20",
  fire: "bg-warning/10 text-warning border-warning/20",
  security: "bg-accent text-accent-foreground border-border",
  rescue: "bg-success/10 text-success border-success/20",
  pediatric: "bg-primary/10 text-primary border-primary/20",
  cardiac: "bg-critical/10 text-critical border-critical/20",
  psych: "bg-muted text-muted-foreground border-border",
};

interface UserProfilePanelProps {
  open: boolean;
  onClose: () => void;
}

type Tab = "profil" | "securite";

export function UserProfilePanel({ open, onClose }: UserProfilePanelProps) {
  const { operator, updateProfile, changePassword } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>("profil");
  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState(operator?.firstName || "");
  const [lastName, setLastName] = useState(operator?.lastName || "");
  const [phone, setPhone] = useState(operator?.phone || "");
  const [selectedSpecialties, setSelectedSpecialties] = useState<string[]>([]);
  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdSuccess, setPwdSuccess] = useState(false);
  const [pwdError, setPwdError] = useState("");
  const [profileSaved, setProfileSaved] = useState(false);

  // Load specialties from DB
  useEffect(() => {
    if (!operator) return;
    supabase.from("users_directory").select("specialties").eq("id", operator.id).single()
      .then(({ data }) => {
        if (data?.specialties) setSelectedSpecialties(data.specialties as string[]);
      });
  }, [operator]);

  if (!open || !operator) return null;

  const toggleSpecialty = (val: string) => {
    setSelectedSpecialties(prev =>
      prev.includes(val) ? prev.filter(s => s !== val) : [...prev, val]
    );
  };

  const handleSaveProfile = async () => {
    updateProfile({ firstName, lastName, phone });
    // Save specialties directly
    await supabase.from("users_directory").update({ specialties: selectedSpecialties } as any).eq("id", operator.id);
    setEditing(false);
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 2000);
  };

  const handleChangePassword = async () => {
    setPwdError("");
    setPwdSuccess(false);
    if (newPwd !== confirmPwd) {
      setPwdError("Les mots de passe ne correspondent pas.");
      return;
    }
    if (newPwd.length < 6) {
      setPwdError("Le mot de passe doit contenir au moins 6 caractères.");
      return;
    }
    const ok = await changePassword(currentPwd, newPwd);
    if (ok) {
      setPwdSuccess(true);
      setCurrentPwd("");
      setNewPwd("");
      setConfirmPwd("");
    } else {
      setPwdError("Mot de passe actuel incorrect.");
    }
  };

  const roleLabels: Record<string, string> = {
    regulateur: "Régulateur",
    superviseur: "Superviseur",
    admin: "Administrateur",
    operateur: "Opérateur",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80">
      <div className="w-full max-w-md bg-card border border-border shadow-xl">
        {/* En-tête */}
        <div className="flex items-center justify-between p-3 border-b border-border">
          <h2 className="text-xs font-semibold text-foreground">Profil Opérateur</h2>
          <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Onglets */}
        <div className="flex border-b border-border">
          {([["profil", "Profil", User], ["securite", "Sécurité", Lock]] as [Tab, string, any][]).map(([id, label, Icon]) => (
            <button key={id} onClick={() => setActiveTab(id)}
              className={cn("flex-1 flex items-center justify-center gap-1.5 py-2 text-[10px] font-medium transition-colors relative",
                activeTab === id ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}>
              {activeTab === id && <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary" />}
              <Icon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>

        {/* Contenu */}
        <div className="p-4 max-h-[60vh] overflow-y-auto">
          {activeTab === "profil" && (
            <div className="space-y-4">
              {/* Avatar et identité */}
              <div className="flex items-center gap-3 pb-3 border-b border-border">
                <div className="w-12 h-12 bg-accent flex items-center justify-center text-sm font-semibold text-foreground">
                  {operator.firstName[0]}{operator.lastName[0]}
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">{operator.firstName} {operator.lastName}</div>
                  <div className="text-[9px] text-primary font-medium">{roleLabels[operator.role]}</div>
                  <div className="text-[9px] text-muted-foreground font-mono">{operator.matricule}</div>
                </div>
                {!editing && (
                  <button onClick={() => setEditing(true)} className="ml-auto p-1.5 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {profileSaved && (
                <div className="flex items-center gap-1.5 p-2 bg-success/10 text-success text-[10px]">
                  <Check className="w-3 h-3" /> Profil mis à jour
                </div>
              )}

              {/* Champs */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Prénom</label>
                  {editing ? (
                    <input value={firstName} onChange={e => setFirstName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-[11px] bg-muted border border-border text-foreground focus:outline-none focus:border-primary" />
                  ) : (
                    <div className="text-[11px] text-foreground px-2.5 py-1.5">{operator.firstName}</div>
                  )}
                </div>
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Nom</label>
                  {editing ? (
                    <input value={lastName} onChange={e => setLastName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-[11px] bg-muted border border-border text-foreground focus:outline-none focus:border-primary" />
                  ) : (
                    <div className="text-[11px] text-foreground px-2.5 py-1.5">{operator.lastName}</div>
                  )}
                </div>
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Courriel</label>
                  <div className="text-[11px] text-muted-foreground px-2.5 py-1.5 font-mono">{operator.email}</div>
                </div>
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Téléphone</label>
                  {editing ? (
                    <input value={phone} onChange={e => setPhone(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-[11px] bg-muted border border-border text-foreground font-mono focus:outline-none focus:border-primary" />
                  ) : (
                    <div className="text-[11px] text-foreground px-2.5 py-1.5 font-mono">{operator.phone}</div>
                  )}
                </div>
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Poste</label>
                  <div className="text-[11px] text-foreground px-2.5 py-1.5">{operator.poste}</div>
                </div>
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Date d'entrée</label>
                  <div className="text-[11px] text-foreground px-2.5 py-1.5">{operator.dateJoined.toLocaleDateString("fr-CD")}</div>
                </div>

                {/* Specialties / Badges */}
                <div>
                  <label className="block text-[9px] text-muted-foreground font-medium mb-1.5 uppercase tracking-wider flex items-center gap-1">
                    <Shield className="w-3 h-3" /> Spécialités d'urgence
                  </label>
                  {editing ? (
                    <div className="flex flex-wrap gap-1.5">
                      {SPECIALTY_OPTIONS.map(s => (
                        <button
                          key={s.value}
                          onClick={() => toggleSpecialty(s.value)}
                          className={cn(
                            "text-[10px] px-2 py-1 rounded-full border transition-colors",
                            selectedSpecialties.includes(s.value)
                              ? "bg-primary text-primary-foreground border-primary"
                              : cn(SPECIALTY_COLORS[s.value] || "bg-muted text-muted-foreground border-border", "hover:border-primary/50")
                          )}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1 px-2.5 py-1.5">
                      {selectedSpecialties.length > 0 ? selectedSpecialties.map(s => (
                        <span key={s} className={cn("text-[10px] px-2 py-0.5 rounded-full border font-medium", SPECIALTY_COLORS[s] || "bg-muted text-muted-foreground border-border")}>
                          {SPECIALTY_OPTIONS.find(o => o.value === s)?.label || s}
                        </span>
                      )) : (
                        <span className="text-[10px] text-muted-foreground italic">Aucune spécialité sélectionnée</span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {editing && (
                <div className="flex gap-2 pt-2">
                  <button onClick={handleSaveProfile}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                    <Save className="w-3 h-3" /> Enregistrer
                  </button>
                  <button onClick={() => setEditing(false)}
                    className="px-4 py-1.5 bg-accent text-muted-foreground text-[10px] hover:text-foreground transition-colors">
                    Annuler
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === "securite" && (
            <div className="space-y-4">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">Modifier le mot de passe</div>

              {pwdSuccess && (
                <div className="flex items-center gap-1.5 p-2 bg-success/10 text-success text-[10px]">
                  <Check className="w-3 h-3" /> Mot de passe modifié
                </div>
              )}
              {pwdError && (
                <div className="flex items-center gap-1.5 p-2 bg-critical/10 text-critical text-[10px]">
                  <AlertTriangle className="w-3 h-3" /> {pwdError}
                </div>
              )}

              <div>
                <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Mot de passe actuel</label>
                <input type="password" value={currentPwd} onChange={e => setCurrentPwd(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-[11px] bg-muted border border-border text-foreground focus:outline-none focus:border-primary" />
              </div>
              <div>
                <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Nouveau mot de passe</label>
                <input type="password" value={newPwd} onChange={e => setNewPwd(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-[11px] bg-muted border border-border text-foreground focus:outline-none focus:border-primary" />
              </div>
              <div>
                <label className="block text-[9px] text-muted-foreground font-medium mb-1 uppercase tracking-wider">Confirmer</label>
                <input type="password" value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-[11px] bg-muted border border-border text-foreground focus:outline-none focus:border-primary" />
              </div>

              <button onClick={handleChangePassword}
                className="w-full py-2 bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors">
                Modifier le mot de passe
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
