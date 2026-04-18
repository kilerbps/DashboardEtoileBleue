/**
 * BlacklistPanel — Gestion de la liste noire des appelants
 */

import { useState } from "react";
import { ShieldBan, Clock, User, Phone, X, Ban, CheckCircle, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBlockedUsers, useBlockCitizen, useUnblockCitizen } from "@/hooks/useBlacklist";
import { toast } from "sonner";

interface BlacklistPanelProps {
  open: boolean;
  onClose: () => void;
  operatorId?: string;
}

const DURATION_OPTIONS = [
  { label: "24 heures", hours: 24 },
  { label: "48 heures", hours: 48 },
  { label: "72 heures", hours: 72 },
  { label: "1 semaine", hours: 168 },
  { label: "1 mois", hours: 720 },
];

function formatExpiry(expiresAt: string) {
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return "Expiré";
  const hours = Math.floor(diff / 3600000);
  if (hours < 24) return `${hours}h restantes`;
  const days = Math.floor(hours / 24);
  return `${days}j restants`;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("fr-CD", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function BlacklistPanel({ open, onClose, operatorId }: BlacklistPanelProps) {
  const { data: blockedUsers = [], isLoading } = useBlockedUsers();
  const blockMutation = useBlockCitizen();
  const unblockMutation = useUnblockCitizen();

  // Manual block form
  const [showForm, setShowForm] = useState(false);
  const [formCitizenId, setFormCitizenId] = useState("");
  const [formReason, setFormReason] = useState("");
  const [formDuration, setFormDuration] = useState(168);

  const activeBlocks = blockedUsers.filter(b => b.is_active && new Date(b.expires_at) > new Date());
  const expiredBlocks = blockedUsers.filter(b => !b.is_active || new Date(b.expires_at) <= new Date());

  const handleBlock = async () => {
    if (!formCitizenId.trim() || !operatorId) return;
    try {
      await blockMutation.mutateAsync({
        citizenId: formCitizenId.trim(),
        blockedBy: operatorId,
        reason: formReason || "Activité suspecte",
        durationHours: formDuration,
      });
      toast.success("Utilisateur bloqué");
      setShowForm(false);
      setFormCitizenId("");
      setFormReason("");
    } catch {
      toast.error("Erreur lors du blocage");
    }
  };

  const handleUnblock = async (blockId: string) => {
    try {
      await unblockMutation.mutateAsync(blockId);
      toast.success("Utilisateur débloqué");
    } catch {
      toast.error("Erreur lors du déblocage");
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2">
            <ShieldBan className="w-5 h-5 text-critical" />
            <h2 className="text-sm font-bold text-foreground">Liste Noire</h2>
            <span className="text-[10px] px-2 py-0.5 bg-critical/10 text-critical font-bold rounded-full">
              {activeBlocks.length} actif{activeBlocks.length > 1 ? "s" : ""}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowForm(!showForm)}
              className="flex items-center gap-1 text-[10px] px-3 py-1.5 bg-critical text-white font-bold rounded hover:bg-critical/80 transition-colors"
            >
              <Ban className="w-3 h-3" /> Bloquer
            </button>
            <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Block form */}
        {showForm && (
          <div className="p-4 border-b border-border bg-muted/30 space-y-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Bloquer un utilisateur</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-muted-foreground mb-1 block">ID Citoyen (UUID)</label>
                <input
                  value={formCitizenId}
                  onChange={e => setFormCitizenId(e.target.value)}
                  placeholder="UUID du citoyen"
                  className="w-full text-[11px] px-2.5 py-1.5 bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div>
                <label className="text-[10px] text-muted-foreground mb-1 block">Durée</label>
                <select
                  value={formDuration}
                  onChange={e => setFormDuration(Number(e.target.value))}
                  className="w-full text-[11px] px-2.5 py-1.5 bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {DURATION_OPTIONS.map(d => (
                    <option key={d.hours} value={d.hours}>{d.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground mb-1 block">Raison</label>
              <input
                value={formReason}
                onChange={e => setFormReason(e.target.value)}
                placeholder="Appels abusifs, trolling, etc."
                className="w-full text-[11px] px-2.5 py-1.5 bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowForm(false)} className="text-[10px] px-3 py-1.5 text-muted-foreground hover:text-foreground">
                Annuler
              </button>
              <button
                onClick={handleBlock}
                disabled={!formCitizenId.trim() || blockMutation.isPending}
                className="text-[10px] px-3 py-1.5 bg-critical text-white font-bold rounded hover:bg-critical/80 disabled:opacity-50"
              >
                {blockMutation.isPending ? "Blocage..." : "Confirmer le blocage"}
              </button>
            </div>
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {isLoading ? (
            <div className="text-center py-8 text-[10px] text-muted-foreground">Chargement...</div>
          ) : activeBlocks.length === 0 && expiredBlocks.length === 0 ? (
            <div className="text-center py-12">
              <ShieldBan className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
              <p className="text-[10px] text-muted-foreground">Aucun utilisateur bloqué</p>
            </div>
          ) : (
            <>
              {activeBlocks.length > 0 && (
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-critical font-semibold mb-2 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> Blocages actifs
                  </div>
                  <div className="space-y-2">
                    {activeBlocks.map(block => (
                      <div key={block.id} className="border border-critical/20 bg-critical/5 rounded p-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 bg-critical/10 rounded-full flex items-center justify-center">
                              <User className="w-3 h-3 text-critical" />
                            </div>
                            <div>
                              <div className="text-[10px] font-mono font-medium text-foreground">{block.citizen_id.slice(0, 8)}...</div>
                              <div className="text-[9px] text-muted-foreground">Bloqué le {formatDate(block.blocked_at)}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] px-2 py-0.5 bg-critical/10 text-critical font-bold rounded-full flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" /> {formatExpiry(block.expires_at)}
                            </span>
                            <button
                              onClick={() => handleUnblock(block.id)}
                              disabled={unblockMutation.isPending}
                              className="text-[9px] px-2 py-1 bg-success/10 text-success font-bold rounded hover:bg-success/20 transition-colors flex items-center gap-1"
                            >
                              <CheckCircle className="w-2.5 h-2.5" /> Débloquer
                            </button>
                          </div>
                        </div>
                        <div className="text-[10px] text-foreground mt-1">
                          <span className="text-muted-foreground">Raison :</span> {block.reason || "Non spécifiée"}
                        </div>
                        {block.notes && (
                          <div className="text-[9px] text-muted-foreground mt-0.5">Note : {block.notes}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {expiredBlocks.length > 0 && (
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
                    Historique ({expiredBlocks.length})
                  </div>
                  <div className="space-y-1.5">
                    {expiredBlocks.slice(0, 20).map(block => (
                      <div key={block.id} className="border border-border rounded p-2.5 opacity-60">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="text-[10px] font-mono text-muted-foreground">{block.citizen_id.slice(0, 8)}...</div>
                            <div className="text-[9px] text-muted-foreground">{block.reason}</div>
                          </div>
                          <span className="text-[9px] text-muted-foreground">{formatDate(block.blocked_at)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Bouton inline pour bloquer un citoyen depuis le CallDetailPanel */
export function BlockCitizenButton({
  citizenId,
  citizenName,
  operatorId,
  callId,
  incidentId,
}: {
  citizenId: string;
  citizenName?: string;
  operatorId: string;
  callId?: string;
  incidentId?: string;
}) {
  const [showDuration, setShowDuration] = useState(false);
  const blockMutation = useBlockCitizen();

  const handleBlock = async (hours: number) => {
    try {
      await blockMutation.mutateAsync({
        citizenId,
        blockedBy: operatorId,
        reason: `Blocage de ${citizenName || "citoyen"} — appel abusif`,
        durationHours: hours,
        callId,
        incidentId,
      });
      toast.success(`${citizenName || "Citoyen"} bloqué pour ${hours < 24 ? hours + "h" : hours / 24 + " jours"}`);
      setShowDuration(false);
    } catch {
      toast.error("Erreur lors du blocage");
    }
  };

  return (
    <div className="relative">
      <button
        onClick={() => setShowDuration(!showDuration)}
        className="flex items-center gap-1 text-[9px] px-2 py-1 bg-critical/10 text-critical font-bold rounded hover:bg-critical/20 transition-colors"
      >
        <Ban className="w-3 h-3" /> Bloquer
      </button>
      {showDuration && (
        <div className="absolute top-full right-0 mt-1 z-30 bg-card border border-border shadow-lg rounded p-2 min-w-[140px]">
          <div className="text-[9px] text-muted-foreground mb-1.5 font-semibold">Durée du blocage</div>
          {DURATION_OPTIONS.map(d => (
            <button
              key={d.hours}
              onClick={() => handleBlock(d.hours)}
              disabled={blockMutation.isPending}
              className="w-full text-left text-[10px] px-2 py-1 hover:bg-accent rounded transition-colors"
            >
              {d.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
