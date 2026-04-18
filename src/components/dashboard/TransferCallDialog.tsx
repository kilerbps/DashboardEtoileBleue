/**
 * TransferCallDialog — Dialog pour sélectionner un opérateur et transférer un appel
 */

import { useState, useEffect } from "react";
import { Phone, PhoneForwarded, User, Search, X, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";

const SPECIALTY_LABELS: Record<string, string> = {
  medical: "Médical",
  trauma: "Trauma",
  fire: "Incendie",
  security: "Sécurité",
  rescue: "Sauvetage",
  pediatric: "Pédiatrie",
  cardiac: "Cardiaque",
  psych: "Psy/Crisis",
};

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

interface Operator {
  id: string;
  full_name: string;
  role: string;
  status: string;
  avatar_url: string | null;
  is_on_call: boolean;
  specialties: string[];
}

interface TransferCallDialogProps {
  open: boolean;
  onClose: () => void;
  onTransfer: (operatorId: string, operatorName: string, notes: string) => void;
  currentUserId?: string;
  callerName?: string;
  /** ID de l'opérateur qui a initié l'appel (pour empêcher le transfert vers lui) */
  callerOperatorId?: string;
}

export function TransferCallDialog({ open, onClose, onTransfer, currentUserId, callerName, callerOperatorId }: TransferCallDialogProps) {
  const [search, setSearch] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedOp, setSelectedOp] = useState<Operator | null>(null);

  const { data: operators = [] } = useQuery({
    queryKey: ["users-directory-transfer"],
    refetchInterval: open ? 5000 : false,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users_directory")
        .select("*")
        .in("role", ["call_center", "superviseur", "admin"])
        .order("last_name");
      if (error) throw error;
      return (data || []).map((d: any) => ({
        id: d.id,
        full_name: `${d.first_name} ${d.last_name}`.trim(),
        role: d.role,
        status: d.status || "offline",
        avatar_url: d.photo_url,
        is_on_call: d.is_on_call || false,
        specialties: d.specialties || [],
      })) as Operator[];
    },
    enabled: open,
  });

  const filtered = operators.filter(o =>
    o.id !== currentUserId &&
    o.id !== callerOperatorId &&
    o.status === "online" &&
    o.full_name.toLowerCase().includes(search.toLowerCase())
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-card border border-border rounded-lg shadow-2xl max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PhoneForwarded className="w-4 h-4 text-warning" />
            <div>
              <h3 className="text-sm font-semibold text-foreground">Transférer l'appel</h3>
              {callerName && <p className="text-[10px] text-muted-foreground">Appel de {callerName}</p>}
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-accent text-muted-foreground rounded transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="p-3 border-b border-border">
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-muted rounded border border-border">
            <Search className="w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Rechercher un opérateur en ligne..."
              className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Operator list */}
        <div className="flex-1 overflow-y-auto p-2 max-h-[300px]">
          {filtered.length === 0 && (
            <div className="text-center py-8">
              <User className="w-8 h-8 text-muted-foreground/20 mx-auto mb-2" />
              <p className="text-[10px] text-muted-foreground">Aucun opérateur en ligne</p>
            </div>
          )}
          {filtered.map(op => (
            <button
              key={op.id}
              onClick={() => setSelectedOp(op)}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2.5 rounded transition-colors text-left",
                selectedOp?.id === op.id ? "bg-primary/10 border border-primary/30" : "hover:bg-accent/50"
              )}
            >
              <div className="relative">
                <div className="w-8 h-8 bg-accent flex items-center justify-center rounded-full">
                  {op.avatar_url ? (
                    <img src={op.avatar_url} alt="" className="w-full h-full object-cover rounded-full" />
                  ) : (
                    <User className="w-4 h-4 text-muted-foreground" />
                  )}
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-card bg-success" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-foreground truncate">{op.full_name}</span>
                  {op.is_on_call && (
                    <span className="text-[8px] text-warning font-medium px-1 py-0.5 bg-warning/10 rounded">En appel</span>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                  <span className="text-[9px] text-muted-foreground capitalize">{op.role}</span>
                  {(op.specialties || []).map(s => (
                    <span key={s} className={cn("text-[8px] px-1 py-0.5 rounded border", SPECIALTY_COLORS[s] || "bg-muted text-muted-foreground border-border")}>
                      {SPECIALTY_LABELS[s] || s}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Notes + Transfer button */}
        {selectedOp && (
          <div className="p-3 border-t border-border space-y-2">
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Notes de transfert (optionnel)..."
              className="w-full px-2.5 py-2 text-xs bg-muted border border-border rounded text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary resize-none"
              rows={2}
            />
            <button
              onClick={() => {
                onTransfer(selectedOp.id, selectedOp.full_name, notes);
                onClose();
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-warning text-warning-foreground font-semibold text-xs rounded-lg hover:bg-warning/90 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              Transférer à {selectedOp.full_name}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
